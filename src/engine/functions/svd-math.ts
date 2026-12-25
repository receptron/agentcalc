/**
 * MSVD, MRANK and MNORM's singular values: the thin singular value decomposition A = U·S·Vᵀ by one-sided
 * (Hestenes) Jacobi rotations, as numpy.linalg.svd(A, full_matrices=False) answers it: values
 * descending, uⱼ turned by leadingSign and vⱼ with it (scikit-learn's svd_flip rule).
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { identity, type Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { largestMagnitude, scaleExponent } from "./equilibration";
import { sweepUntilSettled, type SweepWork } from "./jacobiSweeps";
import { completionCandidates } from "./completion-candidates";
import { isResolved, rotatedRoundings, shiftRounding } from "./rotationRounding";
import { pairSupport, subnormalRounding, touchesSubnormals } from "./pairSupport";
import { columnLength, type ColumnLength, lengthTimesPowerOfTwo, longerFirst } from "./columnLength";
import { dot, euclidean, jacobiRotation, leadingSign, rotatePair, type Rotation, shiftedMatrix, timesSign, transpose, upperPairs } from "./linear-algebra-math";

// Gram–Schmidt projects twice, enough to keep a completed vector orthogonal to working precision.
const PROJECTIONS = 2;

export interface Svd {
  /** Descending, k = min(m, n) of them. */
  values: number[];
  /** m×k. */
  u: Matrix;
  /** n×k. */
  v: Matrix;
  /** Per column of U, whether it was completed rather than computed as A·vⱼ/σⱼ. */
  completed: boolean[];
}

/** The working columns of one sweep, the same columns of V, and each working column's rounding estimate. */
interface Sweeping {
  work: Matrix;
  vColumns: Matrix;
  roundings: number[];
}

/** Turns columns i and j of the working matrix and of V by `rotation`, carrying their rounding estimates from their
 *  `lengths` before it. */
function turn({ work, vColumns, roundings }: Sweeping, [i, j]: [number, number], rotation: Rotation, lengths: [number, number]): void {
  const [wi = [], wj = []] = [work[i], work[j]];
  [roundings[i], roundings[j]] = rotatedRoundings([roundings[i] ?? 0, roundings[j] ?? 0], lengths, rotation, pairSupport(wi, wj));
  rotatePair(wi, wj, rotation);
  rotatePair(vColumns[i] ?? [], vColumns[j] ?? [], rotation);
}

// Below this a squared length has lost digits to the subnormal range (2^-1022 is the smallest normal double).
const SUBNORMAL_RISK = 2 ** -900;
/** The two powers of two that together bring the pair's largest entry into [1, 2): split in two, as 2^-e alone
 *  passes the largest double for the smallest entries. */
function pairShift(largest: number): [number, number] {
  const exponent = Math.floor(Math.log2(largest));
  const half = Math.ceil(exponent / 2);
  return [2 ** -half, 2 ** (half - exponent)];
}

/** A pair's α, β and γ, and the two powers of two they were taken at (1 and 1 when unshifted). */
interface ShiftedProducts {
  products: [number, number, number];
  shift: [number, number];
}

/** α, β and γ of a pair; when either squared length is near the subnormals (or has underflowed to 0 though the column
 *  is not 0), they are taken on the pair shifted together by `largest`'s power of two. Shifting up is exact, shifting
 *  down can round a subnormal entry, and the smaller column's products can still round below the normal range, which
 *  touchesSubnormals (on the unshifted entries) does not see: makesProgress is what keeps such a turn from cycling. */
function pairProducts(wi: readonly number[], wj: readonly number[], products: [number, number, number], largest: number): ShiftedProducts {
  if (Math.min(products[0], products[1]) >= SUBNORMAL_RISK || largest === 0) return { products, shift: [1, 1] };
  const shift = pairShift(largest);
  const [first, second] = shift;
  const shiftedDot = (a: readonly number[], b: readonly number[]): number =>
    a.reduce((sum, value, k) => sum + value * first * second * ((b[k] ?? 0) * first * second), 0);
  return { products: [shiftedDot(wi, wi), shiftedDot(wj, wj), shiftedDot(wi, wj)], shift };
}

// Below the smallest normal double an entry holds fewer digits than a double, and rotations only shed them.
const SMALLEST_NORMAL = 2 ** -1022;

/** A column's largest entry and its length, kept up to date as it rotates. */
interface ColumnSize {
  largest: number;
  length: number;
}

/** `column`'s length from its `squared` length, taken again without underflow where that is near the subnormals. */
const lengthOf = (squared: number, column: readonly number[]): number => (squared >= SUBNORMAL_RISK ? Math.sqrt(squared) : euclidean(column));

/** `column`'s size, its length taken without underflow. */
function sizeOf(column: readonly number[]): ColumnSize {
  return { largest: largestMagnitude(column), length: lengthOf(dot(column, column), column) };
}

/** Whether a column has nothing to rotate: its entries are all subnormal (or 0), too few digits for rotations to settle. */
const isSpent = ({ largest }: ColumnSize): boolean => largest < SMALLEST_NORMAL;

// Past this ratio of |β − α| to |γ|, θ = (β − α)/2γ can overflow; the tangent is then 1/2θ to double precision.
const TANGENT_ONLY = 2 ** 500;

/** jacobiRotation, with the tangent taken as γ/(β − α) where θ would overflow and round the angle to 0. */
function pairRotation(alpha: number, beta: number, gamma: number): Rotation {
  if (Math.abs(beta - alpha) <= TANGENT_ONLY * Math.abs(gamma)) return jacobiRotation(alpha, beta, gamma);
  const tangent = gamma / (beta - alpha);
  const cos = 1 / Math.hypot(1, tangent);
  return { cos, sin: tangent * cos };
}

/** `column` times the power of two that brings its largest entry to [1, 2); exact but where scaling down rounds a
 *  subnormal entry. */
const toUnitScale = (column: readonly number[]): number[] => {
  const exponent = scaleExponent(column);
  return column.map((value) => timesPowerOfTwo(value, -exponent));
};

/** The pair's |cosine|, each column scaled on its own so neither underflows beside the other; 0 where either is 0. */
function pairCosine(wi: readonly number[], wj: readonly number[]): number {
  const [ui, uj] = [toUnitScale(wi), toUnitScale(wj)];
  const lengths = euclidean(ui) * euclidean(uj);
  return lengths === 0 ? 0 : Math.abs(dot(ui, uj)) / lengths;
}

/** Whether `rotation` moves the pair towards orthogonal. A zero sine leaves it as it is; a sine below the normal range
 *  holds too few digits to be trusted (it can swap two entries back and forth for ever), so it is kept only where,
 *  tried on copies, it brings the pair's cosine down or leaves a column spent. */
function makesProgress(wi: readonly number[], wj: readonly number[], rotation: Rotation): boolean {
  if (rotation.sin === 0) return false;
  if (Math.abs(rotation.sin) >= SMALLEST_NORMAL) return true;
  const [triedI, triedJ] = [[...wi], [...wj]];
  rotatePair(triedI, triedJ, rotation);
  // A column turned to only subnormal entries is spent: it rotates no more, whatever cosine its residue keeps.
  const spends = isSpent(sizeOf(triedI)) || isSpent(sizeOf(triedJ));
  return spends || pairCosine(triedI, triedJ) < pairCosine(wi, wj);
}

/** How large γ must be, in the shifted products' scale, to be more than the rounding of the pair's own dot product. */
function crossBar(wi: readonly number[], wj: readonly number[], [si, sj]: [ColumnSize, ColumnSize], scale: number): number {
  const support = pairSupport(wi, wj);
  // The lengths, not √α and √β: a column far smaller than its partner keeps its length where its square underflows.
  const relative = Number.EPSILON * support * (si.length * scale) * (sj.length * scale);
  // Entries or products below the normal range round by an absolute amount, which the relative bar can fall short of.
  return touchesSubnormals(wi, wj) ? relative + subnormalRounding(support, Math.max(si.largest, sj.largest) * scale) : relative;
}

/** Rotates working columns i and j to orthogonality, and the same columns of V; false when already so. Judged on the
 *  pair's own cosine, with no floor from the rest of the matrix, so columns far below the largest are still turned to
 *  orthogonal: a rotation is permitted when |γ| passes crossBar and makesProgress. The rotation is taken from α, β and
 *  γ, which stays right where β underflows beside α; a column of only subnormal entries, judged on its own `sizes`, has
 *  nothing to rotate. */
function rotateOnOwnCosine(sweeping: Sweeping, [i, j]: [number, number], sizes: ColumnSize[]): boolean {
  const [wi = [], wj = []] = [sweeping.work[i], sweeping.work[j]];
  const [si, sj] = [sizes[i], sizes[j]];
  if (si === undefined || sj === undefined || isSpent(si) || isSpent(sj)) return false;
  const { products, shift } = pairProducts(wi, wj, [dot(wi, wi), dot(wj, wj), dot(wi, wj)], Math.max(si.largest, sj.largest));
  const [alpha, beta, gamma] = products;
  if (Math.abs(gamma) <= crossBar(wi, wj, [si, sj], shift[0] * shift[1])) return false;
  const rotation = pairRotation(alpha, beta, gamma);
  if (!makesProgress(wi, wj, rotation)) return false;
  turn(sweeping, [i, j], rotation, [si.length, sj.length]);
  sizes[i] = sizeOf(wi);
  sizes[j] = sizeOf(wj);
  return true;
}

/** Sweeps until one rotates nothing, or the limit; false when the limit is reached first. */
function orthogonalize(sweeping: Sweeping, sweepWork: SweepWork): boolean {
  const pairs = upperPairs(sweeping.work.length);
  const sizes = sweeping.work.map((column) => sizeOf(column));
  const sweep = (): boolean => pairs.reduce((rotated, pair) => rotateOnOwnCosine(sweeping, pair, sizes) || rotated, false);
  return sweepUntilSettled(sweep, sweepWork);
}

// A coordinate's squared residual estimated as 1 − Σ b_i² differs from the projected one's by rounding, a few ε per
// row and basis vector (this many of those marks a near-tie), and by up to a few times the basis's departure from
// orthonormal. Where the basis is far from orthonormal, the estimate is not trusted and every coordinate is eligible.
const TIE_ROUNDINGS = 64;
const DEPARTURE_MARGIN = 4;

/** `vector` less its projections on `basis`, twice over. */
function residual(vector: number[], basis: readonly number[][]): number[] {
  const projectedOff = (remaining: number[], unit: readonly number[]): number[] => {
    const along = dot(unit, remaining);
    return remaining.map((value, index) => value - along * (unit[index] ?? 0));
  };
  return Array.from({ length: PROJECTIONS }).reduce<number[]>((current) => basis.reduce(projectedOff, current), vector);
}

/** Each unit coordinate vector's squared residual off an orthonormal `basis`, 1 − Σ b_i², without projecting it. */
const estimatedResiduals = (basis: readonly number[][], length: number): number[] =>
  Array.from({ length }, (_, index) => 1 - basis.reduce((sum, unit) => sum + (unit[index] ?? 0) ** 2, 0));

/** How far `unit·other` is from what an orthonormal basis gives: 1 for a vector with itself, 0 otherwise. */
const offOrthonormal = (unit: readonly number[], other: readonly number[], same: boolean): number => Math.abs(dot(unit, other) - (same ? 1 : 0));

/** A bound on how far `basis` is from orthonormal: its count times the largest offOrthonormal of a pair. */
const departureFromOrthonormal = (basis: readonly number[][]): number =>
  basis.length *
  basis.reduce((largest, unit, at) => basis.slice(at).reduce((most, other, offset) => Math.max(most, offOrthonormal(unit, other, offset === 0)), largest), 0);

/** The smallest estimate a coordinate may have and still be the one with the largest residual: any, when the basis
 *  departs from orthonormal by more than the band allows for. */
function leastCandidate(basis: readonly number[][], estimates: readonly number[]): number {
  const band = TIE_ROUNDINGS * Number.EPSILON * estimates.length * (basis.length + 1);
  if (!(DEPARTURE_MARGIN * departureFromOrthonormal(basis) <= band)) return -Infinity;
  return estimates.reduce((most, estimate) => Math.max(most, estimate), -Infinity) - band;
}

const unitVector = (index: number, length: number): number[] => Array.from({ length }, (_, at) => (at === index ? 1 : 0));

// Each projected coordinate costs rows × basis, so projecting every tied coordinate of a tall table grows with rows².
// Off an orthonormal basis only this many beyond the basis's count are projected: enough that one lies well off it,
// and none is skipped where the side is no longer than that. Off a basis far from orthonormal the projection need not
// reach its complement from just any coordinate, so every one stays eligible there.
const MOST_PROJECTED = 64;

/** A unit vector orthogonal to `basis`: of the first coordinates whose estimate can be the largest, the first with
 *  the largest projected residual, normalised. No rows × rows table is built. */
function completion(basis: readonly number[][], length: number): number[] {
  const estimates = estimatedResiduals(basis, length);
  const least = leastCandidate(basis, estimates);
  const limit = least === -Infinity ? length : MOST_PROJECTED + basis.length;
  const candidates = completionCandidates(estimates, least, limit);
  const best = candidates.reduce<{ vector: number[]; size: number } | null>((longest, index) => {
    const vector = residual(unitVector(index, length), basis);
    const size = euclidean(vector);
    return longest === null || size > longest.size ? { vector, size } : longest;
  }, null) ?? { vector: unitVector(0, length), size: 1 };
  return best.vector.map((value) => value / best.size);
}

/** `column` normalised after scaling it on its own, so a column near the subnormals, whose length rounds there, still
 *  comes out of unit length. */
const unitAtOwnScale = (column: readonly number[]): number[] => {
  const scaled = toUnitScale(column);
  const length = euclidean(scaled);
  return scaled.map((value) => value / length);
};

// Dividing each of two columns by its length rounds every entry by up to half an ε, which moves their dot by up to ε.
const NORMALIZING_ROUNDING = 1;

/** Whether `unit` is as near orthogonal to each of `basis` as the sweeps leave two columns they stop rotating, counted
 *  on the rows either uses so a zero row does not move the bar, plus what normalising the two rounds. */
const isOrthogonalTo = (unit: readonly number[], basis: readonly number[][]): boolean =>
  basis.every((other) => Math.abs(dot(other, unit)) <= Number.EPSILON * (pairSupport(other, unit) + NORMALIZING_ROUNDING));

/** wⱼ/σⱼ in σ's order where it is kept: σⱼ above σmax·ε, or below it, far longer than its rounding estimate and
 *  orthogonal to every vector kept before it (a direction the sweeps resolved, not rounding); null where it is to be
 *  completed. */
function keptVectors({ work, roundings }: Sweeping, norms: number[], order: number[]): (number[] | null)[] {
  const floor = (norms[order[0] ?? 0] ?? 0) * Number.EPSILON;
  const kept: number[][] = [];
  const keep = (unit: number[]): number[] => {
    kept.push(unit);
    return unit;
  };
  return order.map((index) => {
    const [column = [], norm = 0] = [work[index], norms[index]];
    if (norm > floor) return keep(column.map((value) => value / norm));
    if (!(norm > 0) || !isResolved(norm, roundings[index] ?? Infinity)) return null;
    const unit = unitAtOwnScale(column);
    return isOrthogonalTo(unit, kept) ? keep(unit) : null;
  });
}

/** The left vectors uⱼ = wⱼ/σⱼ in σ's order; one not kept is completed off every kept vector and the completions
 *  before it. */
function leftVectors(sweeping: Sweeping, norms: number[], order: number[]): { columns: number[][]; completed: boolean[] } {
  const vectors = keptVectors(sweeping, norms, order);
  const basis = vectors.filter((vector): vector is number[] => vector !== null);
  const length = sweeping.work[0]?.length ?? 0;
  const columns = vectors.map((vector) => {
    if (vector !== null) return vector;
    const completed = completion(basis, length);
    basis.push(completed);
    return completed;
  });
  return { columns, completed: vectors.map((vector) => vector === null) };
}

/** A tall matrix's columns swept to orthogonality, worked on the matrix shifted by a power of two to bring its
 *  largest magnitude into [1, 2), and that power; null when the sweeps do not settle. */
function sweptTall(matrix: Matrix, sweepWork: SweepWork): { sweeping: Sweeping; exponent: number } | null {
  const exponent = scaleExponent(matrix.flat());
  const work = transpose(shiftedMatrix(matrix, -exponent));
  const columns = transpose(matrix);
  const roundings = work.map((column, index) => shiftRounding(columns[index] ?? [], column, exponent));
  const sweeping = { work, vColumns: identity(work.length), roundings };
  return orthogonalize(sweeping, sweepWork) ? { sweeping, exponent } : null;
}

const ZERO_LENGTH: ColumnLength = { mantissa: 0, exponent: 0 };

/** Each swept column's length, held apart from its scale and as the shifted number, and the columns longest first. */
function measured(work: readonly number[][]): { lengths: ColumnLength[]; norms: number[]; order: number[] } {
  const lengths = work.map(columnLength);
  const norms = lengths.map((length) => lengthTimesPowerOfTwo(length, 0));
  const order = lengths.map((_, index) => index).toSorted((left, right) => longerFirst(lengths[left] ?? ZERO_LENGTH, lengths[right] ?? ZERO_LENGTH));
  return { lengths, norms, order };
}

/** The decomposition of an m×n matrix with m ≥ n; null when the sweeps do not settle. */
function tallSvd(matrix: Matrix, sweepWork: SweepWork): Svd | null {
  const swept = sweptTall(matrix, sweepWork);
  if (swept === null) return null;
  const { sweeping, exponent } = swept;
  const { lengths, norms, order } = measured(sweeping.work);
  const left = leftVectors(sweeping, norms, order);
  const { vColumns } = sweeping;
  return {
    values: order.map((index) => lengthTimesPowerOfTwo(lengths[index] ?? ZERO_LENGTH, exponent)),
    u: transpose(left.columns),
    v: transpose(order.map((index) => vColumns[index] ?? [])),
    completed: left.completed,
  };
}

/** A tall matrix's right singular vectors V (columns in σ's descending order) with its singular values still shifted
 *  by 2^-exponent, from the same sweeps as singularValueDecomposition but building no left vector, so a value past
 *  the largest number or a rank-deficient matrix with many rows costs nothing more; null when the sweeps do not settle. */
export function rightSingularVectors(matrix: Matrix): { shiftedValues: number[]; values: number[]; exponent: number; v: Matrix } | null {
  const swept = sweptTall(matrix, { sweeps: 0 });
  if (swept === null) return null;
  const { exponent } = swept;
  const { work, vColumns } = swept.sweeping;
  const { lengths, norms, order } = measured(work);
  const ordered = order.map((index) => lengths[index] ?? ZERO_LENGTH);
  return {
    shiftedValues: order.map((index) => norms[index] ?? 0),
    values: ordered.map((length) => lengthTimesPowerOfTwo(length, exponent)),
    exponent,
    v: transpose(order.map((index) => vColumns[index] ?? [])),
  };
}

/** Each uⱼ turned by leadingSign and vⱼ with it, so U·S·Vᵀ is unchanged. */
function signed({ values, u, v, completed }: Svd): Svd {
  const signs = transpose(u).map(leadingSign);
  const turn = (matrix: Matrix): Matrix => matrix.map((row) => row.map((value, col) => timesSign(value, signs[col] ?? 1)));
  return { values, u: turn(u), v: turn(v), completed };
}

/** The thin SVD of any non-empty matrix: one wider than tall is worked as its transpose. #NUM! when a
 *  value passes the largest number or the sweeps do not settle. */
export function singularValueDecomposition(matrix: Matrix, sweepWork: SweepWork = { sweeps: 0 }): Svd | SpreadsheetError {
  const tall = matrix.length >= (matrix[0]?.length ?? 0);
  const worked = tallSvd(tall ? matrix : transpose(matrix), sweepWork);
  if (worked === null || !worked.values.every(Number.isFinite)) return NUM_ERROR;
  // A wide matrix's completions are in V, its transpose's U.
  return signed(tall ? worked : { values: worked.values, u: worked.v, v: worked.u, completed: worked.values.map(() => false) });
}

/** singularValueDecomposition's values alone, from the same sweeps; no left vector is built or completed, so a
 *  rank-deficient matrix with many rows costs nothing more. #NUM! where singularValueDecomposition is. */
export function singularValues(matrix: Matrix): number[] | SpreadsheetError {
  const tall = matrix.length >= (matrix[0]?.length ?? 0);
  const right = rightSingularVectors(tall ? matrix : transpose(matrix));
  if (right === null) return NUM_ERROR;
  return right.values.every(Number.isFinite) ? right.values : NUM_ERROR;
}

/** The thin SVD of a tall matrix kept to its singular values above `cutoff`·σmax, from the same sweeps as
 *  singularValueDecomposition (unsigned); no left vector is completed for the rest, so a rank-deficient matrix with
 *  many rows costs nothing more. #NUM! when the sweeps do not settle. */
export function tallKeptSvd(matrix: Matrix, cutoff: number, sweepWork: SweepWork = { sweeps: 0 }): Svd | SpreadsheetError {
  const swept = sweptTall(matrix, sweepWork);
  if (swept === null) return NUM_ERROR;
  const { exponent } = swept;
  const { work, vColumns } = swept.sweeping;
  const lengths = work.map(columnLength);
  const norms = lengths.map((length) => lengthTimesPowerOfTwo(length, 0));
  const threshold = cutoff * Math.max(...norms);
  const kept = norms.map((norm, index) => ({ norm, index })).filter(({ norm }) => norm > threshold);
  return {
    values: kept.map(({ index }) => lengthTimesPowerOfTwo(lengths[index] ?? ZERO_LENGTH, exponent)),
    u: transpose(kept.map(({ index }) => unitAtOwnScale(work[index] ?? []))),
    v: transpose(kept.map(({ index }) => vColumns[index] ?? [])),
    completed: kept.map(() => false),
  };
}
