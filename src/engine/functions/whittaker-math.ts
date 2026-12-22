/**
 * Whittaker-Henderson smoothing as scipy's `signal.whittaker_henderson` with a given λ: the x minimising
 * Σ (yᵢ − xᵢ)² + λ Σ (Δᵖ xᵢ)². Its normal equations (I + λDᵀD) x = y have condition 1 + λ·4ᵖ at most, and the solver is
 * chosen by it: near the identity (λ·4ᵖ ≤ 1) their band is factored by LDLᵀ as scipy does, which keeps a tail far
 * below the largest value; beyond that the least-squares form [I; √λ·D] x ≈ [y; 0] is reduced by Givens rotations, whose condition
 * is the square root. Where even that passes 2^32, or λ·ε passes 8 as in scipy, the answer is the limit, the
 * least-squares polynomial of degree p − 1 (scipy's fallback; past 2^32 the bound is this engine's choice). Accuracy
 * is relative to the largest value, as scipy's, not to each cell's own size: where 1 + λ rounds or a cell's terms
 * cancel, the cell is accurate to the rounding of the larger terms. Pure.
 */

import { exactDot, scaledSum, scaledSumOfProducts } from "./exact-residual-math";
import { dot, euclidean } from "./linear-algebra-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

// The factorisations, and the polynomial limit's sweeps, cost about n·(p + 1)² steps; past this many the call is
// #NUM!, so a sheet cannot stall.
export const WHITTAKER_WORK_LIMIT = 4_000_000;
// log₂ of λ·4ᵖ past which the rotations' condition, its square root, passes 2^32 and half the digits are gone.
const LOST_DIGITS_LOG2 = 64;
// scipy answers the polynomial limit once λ·ε passes this: the identity is lost in λDᵀD.
const SWAMPED_IDENTITY = 8;
// Values whose largest is below 2^−this are shifted up to it, so rotations of subnormals keep their digits.
const SMALLEST_SAFE_EXPONENT = 500;
// The powers of two overflowed cells are retried at, smallest first so a tail loses the fewest bits; the solvers
// grow values by less than 2^64.
const DOWNSHIFTS = [1, 2, 4, 8, 16, 32, 64];
// A cell within this fraction of the largest number may be on either side of it by a solve's rounding (the rotations
// keep about half the digits at worst), so it is solved again about the values' centre.
const NEAR_LARGEST = 2 ** -20;
// A cell past the largest number by at most this fraction is taken as within it: a solve's rounding, not an overflow.
const OVERFLOW_ROUNDING = 2 ** -46;

/** The coefficients of the p-th forward difference, (−1)^(p−m) C(p, m) for m from 0 to p. */
export function differenceWeights(order: number): number[] {
  return Array.from({ length: order }).reduce<number[]>((weights) => [...weights, 0].map((weight, m) => (weights[m - 1] ?? 0) - weight), [1]);
}

/** A banded upper-triangular R: row j holds columns j to j + p, with its share of Qᵀ[y; 0]. */
interface BandedR {
  rows: (number[] | undefined)[];
  rhs: number[];
}

/** One step of adding a row: rotate it against R's row at `column` (or take that row's place when it is empty), then
 *  drop its now-zero first entry. Answers the row left over, or null once placed or zero. */
function rotateInto(r: BandedR, column: number, row: number[], rhs: number): [number[], number] | null {
  const existing = r.rows[column];
  if (existing === undefined) {
    r.rows[column] = row;
    r.rhs[column] = rhs;
    return null;
  }
  const [lead = 0, incoming = 0] = [existing[0], row[0]];
  const length = Math.hypot(lead, incoming);
  const [cosine, sine] = length === 0 ? [1, 0] : [lead / length, incoming / length];
  const leftover = row.map((value, k) => cosine * value - sine * (existing[k] ?? 0));
  existing.forEach((value, k) => (existing[k] = cosine * value + sine * (row[k] ?? 0)));
  const ownRhs = r.rhs[column] ?? 0;
  r.rhs[column] = cosine * ownRhs + sine * rhs;
  const rest = [...leftover.slice(1), 0];
  // A row with no entries left carries only residual, which the solution does not need.
  return rest.some((value) => value !== 0) ? [rest, cosine * rhs - sine * ownRhs] : null;
}

/** Adds a row whose entries start at `column` to R, rotating it down the band until it is placed or zero; it never
 *  travels more than about p + 1 rows, since the rows past those it reaches are still empty. */
function addRow(r: BandedR, column: number, row: number[], rhs: number): void {
  if (column >= r.rows.length) return;
  const next: [number[], number] | null = row[0] === 0 && r.rows[column] !== undefined ? [[...row.slice(1), 0], rhs] : rotateInto(r, column, row, rhs);
  if (next !== null) addRow(r, column + 1, ...next);
}

/** R and Qᵀ[y; 0] for [I; √λ·D], rows added in order of their first column. */
function reduced(values: readonly number[], lambda: number, order: number): BandedR {
  const scaled = differenceWeights(order).map((weight) => weight * Math.sqrt(lambda));
  const r: BandedR = { rows: values.map(() => undefined), rhs: values.map(() => 0) };
  values.forEach((value, i) => {
    addRow(r, i, [1, ...scaled.map(() => 0)], value);
    if (i + order < values.length) addRow(r, i, [...scaled], 0);
  });
  return r;
}

/** x solving R x = Qᵀ[y; 0] by back substitution. */
function backSubstituted({ rows, rhs }: BandedR): number[] {
  const x: number[] = rows.map(() => 0);
  rows.forEach((_, at) => {
    const j = rows.length - 1 - at;
    const row = rows[j] ?? [1];
    const later = row.slice(1).reduce((sum, entry, k) => sum + entry * (x[j + k + 1] ?? 0), 0);
    x[j] = ((rhs[j] ?? 0) - later) / (row[0] ?? 1);
  });
  return x;
}

/** A symmetric band matrix: entry(i, k) is the entry at row i, column i − k, for k from 0 to width. */
interface Band {
  size: number;
  width: number;
  entry: (i: number, k: number) => number;
}

/** Σ wᵢ₋ᵣ·wᵢ₋ₖ₋ᵣ over the difference rows r that reach both columns i and i − k, r ascending. */
function penaltyAt(weights: readonly number[], lastRow: number, i: number, k: number): number {
  const first = Math.max(0, i - weights.length + 1);
  const rows = Array.from({ length: Math.max(0, Math.min(i - k, lastRow) - first + 1) }, (_, at) => first + at);
  return rows.reduce((sum, r) => sum + (weights[i - r] ?? 0) * (weights[i - k - r] ?? 0), 0);
}

/** I + λ DᵀD for D the (size − p) × size p-th difference matrix. Rows every difference row reaches share one sum per
 *  diagonal, worked out once. */
function penalisedBand(size: number, lambda: number, weights: readonly number[]): Band {
  const width = weights.length - 1;
  const lastRow = size - 1 - width;
  const interior = Array.from({ length: width + 1 }, (_, k) => penaltyAt(weights, width, width, k));
  const entry = (i: number, k: number): number => {
    const product = i >= width && i - k <= lastRow ? (interior[k] ?? 0) : penaltyAt(weights, lastRow, i, k);
    return (k === 0 ? 1 : 0) + lambda * product;
  };
  return { size, width, entry };
}

interface Factors {
  /** lower[i][k − 1] is L at row i, column i − k. */
  lower: number[][];
  diagonal: number[];
}

const lowerAt = ({ lower }: Factors, i: number, j: number): number => (i === j ? 1 : (lower[i]?.[i - j - 1] ?? 0));

/** The LDLᵀ factors of a symmetric positive definite band. */
function factored({ size, width, entry }: Band): Factors {
  const factors: Factors = { lower: [], diagonal: [] };
  Array.from({ length: size }).forEach((_, i) => {
    const row: number[] = Array.from({ length: Math.min(width, i) }, () => 0);
    factors.lower.push(row);
    const reach = Math.max(0, i - width);
    const carried = (j: number): number =>
      Array.from({ length: j - reach }, (__, at) => reach + at).reduce(
        (sum, m) => sum + lowerAt(factors, i, m) * lowerAt(factors, j, m) * (factors.diagonal[m] ?? 0),
        0,
      );
    Array.from({ length: i - reach }, (__, at) => reach + at).forEach((j) => {
      row[i - j - 1] = (entry(i, i - j) - carried(j)) / (factors.diagonal[j] ?? 1);
    });
    factors.diagonal.push(entry(i, 0) - carried(i));
  });
  return factors;
}

/** x solving L D Lᵀ x = y, for factors of a band `width` wide. */
function solved(factors: Factors, width: number, values: readonly number[]): number[] {
  const forward: number[] = [];
  values.forEach((value, i) => forward.push(value - (factors.lower[i] ?? []).reduce((sum, entry, at) => sum + entry * (forward[i - at - 1] ?? 0), 0)));
  const backward: number[] = values.map(() => 0);
  forward.forEach((_, at) => {
    const i = values.length - 1 - at;
    const below = Array.from({ length: Math.min(width, values.length - 1 - i) }, (__, offset) => i + offset + 1);
    const later = below.reduce((sum, q) => sum + lowerAt(factors, q, i) * (backward[q] ?? 0), 0);
    backward[i] = (forward[i] ?? 0) / (factors.diagonal[i] ?? 1) - later;
  });
  return backward;
}

/** The vector less its components along each of the orthonormal `basis`, one after another. */
const orthogonalised = (vector: readonly number[], basis: readonly (readonly number[])[]): number[] =>
  basis.reduce<number[]>(
    (remaining, direction) => {
      const along = dot(direction, remaining);
      return remaining.map((value, i) => value - along * (direction[i] ?? 0));
    },
    [...vector],
  );

const normalised = (vector: readonly number[]): number[] => {
  const length = euclidean(vector);
  return vector.map((value) => value / length);
};

/** An orthonormal basis of the polynomials of degree below `size` at `points`, each new one t times the last made
 *  orthogonal to all before it (Arnoldi), which stays accurate where the monomials t^k become nearly parallel. */
function polynomialBasis(points: readonly number[], size: number): number[][] {
  return Array.from({ length: size - 1 }).reduce<number[][]>(
    (basis) => {
      const last = basis.at(-1) ?? [];
      return [
        ...basis,
        normalised(
          orthogonalised(
            points.map((t, i) => t * (last[i] ?? 0)),
            basis,
          ),
        ),
      ];
    },
    [normalised(points.map(() => 1))],
  );
}

/** A scaled sum divided by `divisor`, rounded once more. */
const quotient = ({ mantissa, exponent }: ScaledNumber, divisor: number): number => timesPowerOfTwo(mantissa / divisor, exponent);

/** The mean of the values from their exact sum, kept scaled until the division. */
const exactMean = (values: readonly number[]): number => quotient(scaledSum(values.map((value) => [value, 0])), values.length);

/** The least-squares line through the values at 0, 1, …: the mean and the slope against indices centred on the middle
 *  (exact in binary), each from an exact sum rounded before its division. */
function exactLine(values: readonly number[]): number[] {
  const count = values.length;
  const centred = values.map((_, at) => at - (count - 1) / 2);
  const mean = exactMean(values);
  const slope = quotient(scaledSumOfProducts(0, centred, values), (count * (count * count - 1)) / 12);
  return centred.map((offset) => mean + slope * offset);
}

/** The least-squares polynomial of degree order − 1 through the values at 0, 1, … (numpy's Polynomial.fit where it
 *  keeps full rank), as their projection onto an orthonormal polynomial basis over [−1, 1]. */
function polynomialLimit(values: readonly number[], order: number): number[] {
  if (order === 1) {
    const mean = exactMean(values);
    return values.map(() => mean);
  }
  if (order === 2) return exactLine(values);
  const step = 2 / (values.length - 1);
  const basis = polynomialBasis(
    values.map((_, at) => at * step - 1),
    order,
  );
  const weights = basis.map((direction) => exactDot(direction, values));
  return values.map((_, i) => basis.reduce((sum, direction, k) => sum + (direction[i] ?? 0) * (weights[k] ?? 0), 0));
}

/** Whether the smoothing of `count` values at `order` fits the work limit. */
export const fitsWorkLimit = (count: number, order: number): boolean => count * (order + 1) ** 2 <= WHITTAKER_WORK_LIMIT;

export type WhittakerSolver = "factored" | "rotated" | "polynomial";

/** The solver the conditioning calls for (see the header), comparing λ itself with the powers of two. */
export function solverFor(lambda: number, order: number): WhittakerSolver {
  if (lambda * Number.EPSILON > SWAMPED_IDENTITY || lambda > 2 ** (LOST_DIGITS_LOG2 - 2 * order)) return "polynomial";
  return lambda <= 2 ** (-2 * order) ? "factored" : "rotated";
}

function solvedSmooth(values: readonly number[], lambda: number, order: number): number[] {
  const solver = solverFor(lambda, order);
  if (solver === "polynomial") return polynomialLimit(values, order);
  if (solver === "factored") return solved(factored(penalisedBand(values.length, lambda, differenceWeights(order))), order, values);
  return backSubstituted(reduced(values, lambda, order));
}

/** The smallest and the largest value. */
const rangeOf = (values: readonly number[]): [number, number] =>
  values.reduce<[number, number]>(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]);

/** A solve's frame: the values in units of 2^unit, less a centre the penalty leaves alone (0; or the values' midpoint
 *  at order 1, or their least-squares polynomial of degree order − 1 beyond, in those units), divided by 2^shift. Keeping the centre in units of about 1 lets it
 *  and the difference stay finite near the largest number. */
interface Frame {
  centres: readonly number[];
  unit: number;
  shift: number;
}

const frameValue = (value: number, centre: number, { unit, shift }: Frame): number => timesPowerOfTwo(timesPowerOfTwo(value, -unit) - centre, -shift);

/** A solved cell restored to the values' scale; past the largest number by no more than a solve's rounding, it is the
 *  largest. */
function restored(cell: number, centre: number, { unit, shift }: Frame): number {
  const inUnits = timesPowerOfTwo(cell, shift) + centre;
  const value = timesPowerOfTwo(inUnits, unit);
  if (Number.isFinite(value) || !Number.isFinite(inUnits)) return value;
  return Math.abs(inUnits) <= timesPowerOfTwo(Number.MAX_VALUE, -unit) * (1 + OVERFLOW_ROUNDING) ? Math.sign(inUnits) * Number.MAX_VALUE : value;
}

/** The smooth of the values in a frame: `raw` as solved, `cells` restored. Every solver commutes with the frame, since
 *  the centre is smoothed to itself. */
function framedSmooth(values: readonly number[], lambda: number, order: number, frame: Frame): { raw: number[]; cells: number[] } {
  const framed = values.map((value, at) => frameValue(value, frame.centres[at] ?? 0, frame));
  const raw = solvedSmooth(framed, lambda, order);
  return { raw, cells: raw.map((cell, at) => restored(cell, frame.centres[at] ?? 0, frame)) };
}

/** Each overflowed cell of `smooth` taken from `again`; a finite cell is never touched by an overflow, since every
 *  solver only multiplies the values by finite coefficients and adds them. */
const merged = (smooth: readonly number[], again: readonly number[]): number[] =>
  smooth.map((value, at) => (Number.isFinite(value) ? value : (again[at] ?? Number.NaN)));

/** `smooth` with its overflowed cells solved again at each shift in turn, stopping once a solve is finite before its
 *  restoration, after which a larger shift only drops bits. */
function downshifted(values: readonly number[], lambda: number, order: number, smooth: number[], shifts: readonly number[]): number[] {
  const [shift, ...rest] = shifts;
  if (shift === undefined || smooth.every(Number.isFinite)) return smooth;
  const { raw, cells } = framedSmooth(values, lambda, order, { centres: values.map(() => 0), unit: shift, shift: 0 });
  const next = merged(smooth, cells);
  return raw.every(Number.isFinite) ? next : downshifted(values, lambda, order, next, rest);
}

/** The frame about the values' own centre, in units of their largest: their midpoint at order 1, beyond it their
 *  least-squares polynomial of degree order − 1. */
function centredFrame(values: readonly number[], order: number): Frame {
  const [low, high] = rangeOf(values);
  const unit = Math.floor(Math.log2(Math.max(-low, high))) + 1;
  const inUnits = values.map((value) => timesPowerOfTwo(value, -unit));
  const [lowInUnits, highInUnits] = rangeOf(inUnits);
  const centres = order === 1 ? inUnits.map(() => lowInUnits / 2 + highInUnits / 2) : polynomialLimit(inUnits, order);
  const largest = inUnits.reduce((most, value, at) => Math.max(most, Math.abs(value - (centres[at] ?? 0))), 0);
  return { centres, unit, shift: largest === 0 ? 0 : Math.floor(Math.log2(largest)) };
}

/** Whether a cell is finite and farther below the largest number than a solve's error, so no retry can move it past. */
const settled = (cell: number): boolean => Number.isFinite(cell) && Math.abs(cell) <= Number.MAX_VALUE * (1 - NEAR_LARGEST);

/** `smooth` with each cell that is not settled solved again about the values' centre. */
function centredWhereUnsettled(values: readonly number[], lambda: number, order: number, smooth: readonly number[]): number[] {
  const centred = framedSmooth(values, lambda, order, centredFrame(values, order)).cells;
  return smooth.map((cell, at) => (settled(cell) ? cell : (centred[at] ?? Number.NaN)));
}

/** The Whittaker-Henderson smooth of `values` (more than `order` of them) with penalty `lambda`, 0 or more; a constant
 *  series is its own. Tiny values are shifted up first. Cells that overflow are solved again with the values shifted
 *  down by 1, 2, 4, … 64 bits in turn, and those that still do, or lie within a solve's error of the largest number,
 *  about the values' centre, shifted to about 1, where that error is the centre's deviation's. */
export function whittaker(values: readonly number[], lambda: number, order: number): number[] {
  if (lambda === 0 || values.every((value) => value === values[0])) return [...values];
  const [low, high] = rangeOf(values);
  const exponent = Math.floor(Math.log2(Math.max(-low, high)));
  const zeros = values.map(() => 0);
  const direct = framedSmooth(values, lambda, order, { centres: zeros, unit: Math.min(0, exponent + SMALLEST_SAFE_EXPONENT), shift: 0 }).cells;
  const shifted = downshifted(values, lambda, order, direct, DOWNSHIFTS);
  const kept = shifted.every(settled) ? shifted : centredWhereUnsettled(values, lambda, order, shifted);
  // At order 1 every answer is an average of the values (the inverse is nonnegative with rows summing to 1).
  return order === 1 ? kept.map((cell) => (Number.isFinite(cell) ? Math.min(high, Math.max(low, cell)) : cell)) : kept;
}
