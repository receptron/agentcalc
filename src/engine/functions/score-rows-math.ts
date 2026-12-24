/**
 * The middle of a sandwich covariance as the Gram matrix of rows in the coefficients' coordinates, where a variance is
 * a sum of squares. Cluster sums its factor-weighted design rows within each group and HAC over every run of up to
 * L + 1 neighbours, exactly, before exact-scores-math.ts takes them into those coordinates; HC uses each
 * observation's own row. Pure.
 */

import type { DesignSums } from "./exact-scores-math";
import { compensatedDot } from "./compensatedDot";
import { twoProduct } from "./double-double-math";
import { productPieces, roundedSum, scaledOf, type Piece } from "./exact-residual-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

const zeros = (size: number): bigint[] => Array.from({ length: size }, () => 0n);

const added = (sum: readonly bigint[], row: readonly bigint[], sign: bigint): bigint[] => sum.map((value, c) => value + sign * (row[c] ?? 0n));

/** The rows summed within each group, `groups` each row's group from 0 to count − 1. */
export function groupSums({ rows, power, denominator }: DesignSums, groups: readonly number[], count: number, size: number): DesignSums {
  const sums = Array.from({ length: count }, () => zeros(size));
  rows.forEach((row, at) => {
    const group = groups[at] ?? 0;
    sums[group] = added(sums[group] ?? zeros(size), row, 1n);
  });
  return { rows: sums, power, denominator };
}

/** The rows summed over every run of up to `span` neighbours that holds one, the ends' shorter runs included: each
 *  run the one before with its next row added and its first taken away. */
export function windowSums({ rows, power, denominator }: DesignSums, span: number, size: number): DesignSums {
  if (span === 1) return { rows: [...rows], power, denominator };
  const state = { sum: zeros(size) };
  const runs = Array.from({ length: rows.length + span - 1 }, (_, end) => {
    const [incoming, outgoing] = [rows[end], rows[end - span]];
    if (incoming) state.sum = added(state.sum, incoming, 1n);
    if (outgoing) state.sum = added(state.sum, outgoing, -1n);
    return state.sum;
  });
  return { rows: runs, power, denominator };
}

const ZERO_SCORE: ScaledNumber = { mantissa: 0, exponent: 0 };

// A coordinate whose nonzero scores lie within 2^SHARED_SPAN of its largest shares one power-of-two shift: shifted to
// at most 1, a weighted score and its partner stay inside Dekker's range, so Dot2 keeps every product's error.
const SHARED_SPAN = 400;

const powerOf = ({ mantissa, exponent }: ScaledNumber): number => exponent + Math.floor(Math.log2(Math.abs(mantissa)));

/** Each coordinate's largest power among its nonzero scores, or null where they span more than SHARED_SPAN. */
function sharedPowers(rows: readonly ScaledNumber[][], size: number): (number | null)[] {
  return Array.from({ length: size }, (_, c) => {
    const powers = rows
      .map((row) => row[c] ?? ZERO_SCORE)
      .filter(({ mantissa }) => mantissa !== 0)
      .map(powerOf);
    const [top, bottom] = powers.reduce(([high, low], power) => [Math.max(high, power), Math.min(low, power)], [-Infinity, Infinity]);
    if (powers.length === 0) return 0;
    return top - bottom <= SHARED_SPAN ? top + 1 : null;
  });
}

/** Coordinate c of every row as doubles shifted by 2^−shift, exactly: each lies within 2^SHARED_SPAN below 1. */
const shiftedColumn = (rows: readonly ScaledNumber[][], c: number, shift: number): number[] =>
  rows.map((row) => {
    const { mantissa, exponent } = row[c] ?? ZERO_SCORE;
    return timesPowerOfTwo(mantissa, exponent - shift);
  });

/** Each row times factor·ωᵢ, the left side of each product. */
const weightedRows = (rows: readonly ScaledNumber[][], weights: readonly number[], factor: number): ScaledNumber[][] =>
  rows.map((row, i) => {
    const weight = factor * (weights[i] ?? 0);
    return row.map(({ mantissa, exponent }) => ({ mantissa: mantissa * weight, exponent }));
  });

/** One side of the Gram matrix: its rows, each coordinate shifted to doubles where it can share one shift, and each
 *  coordinate's entries with their mantissas brought near 1, formed once when an entry first needs them. */
interface GramSide {
  rows: readonly ScaledNumber[][];
  shifts: (number | null)[];
  shifted: (number[] | null)[];
  normal: Map<number, ScaledNumber[]>;
}

function gramSide(rows: readonly ScaledNumber[][], size: number): GramSide {
  const shifts = sharedPowers(rows, size);
  return { rows, shifts, shifted: shifts.map((shift, c) => (shift === null ? null : shiftedColumn(rows, c, shift))), normal: new Map() };
}

/** Coordinate c of every row with its mantissa brought near 1. */
function normalColumn(side: GramSide, c: number): ScaledNumber[] {
  const known = side.normal.get(c);
  if (known) return known;
  const column = side.rows.map((row) => {
    const { mantissa, exponent } = row[c] ?? ZERO_SCORE;
    return scaledOf(mantissa, exponent);
  });
  side.normal.set(c, column);
  return column;
}

const SMALLEST_NORMAL = 2 ** -1022;

// The rows, over every entry, that may be summed from exact pieces: each costs a product's pieces and their share of the
// rounded sum, many times a compensated product, so an entry the rest of this cannot pay is summed with Dot2's accuracy instead.
export const PIECES_ROW_BUDGET = 2 ** 15;

/** What is left of the pieces budget. */
interface PiecesBudget {
  rows: number;
}

/** Σᵢ left[i][j]·right[i][l], rounded once from each product's exact pieces. */
function piecesEntry(left: GramSide, right: GramSide, j: number, l: number): number {
  const rightColumn = normalColumn(right, l);
  return roundedSum(normalColumn(left, j).flatMap((u, i) => productPieces(u, rightColumn[i] ?? ZERO_SCORE)));
}

// Products are summed in bands of this many binary orders, each band's products scaled to doubles exactly at its floor.
const BAND_SPAN = 512;

/** A band's running sum and the error each addition left, as Ogita, Rump and Oishi's Sum2. */
interface BandSum {
  sum: number;
  carry: number;
}

function addInto(bands: Map<number, BandSum>, band: number, term: number): void {
  const running = bands.get(band) ?? { sum: 0, carry: 0 };
  const sum = running.sum + term;
  const back = sum - running.sum;
  bands.set(band, { sum, carry: running.carry + (running.sum - (sum - back)) + (term - back) });
}

/** Σᵢ left[i][j]·right[i][l] with Dot2's accuracy, as a shared shift has, whatever the products' range: each product's
 *  two exact parts summed by Sum2 within its band, every band's sum and carry then rounded once together. */
function bandedEntry(left: GramSide, right: GramSide, j: number, l: number): number {
  const rightColumn = normalColumn(right, l);
  const bands = new Map<number, BandSum>();
  normalColumn(left, j).forEach((u, i) => {
    const v = rightColumn[i] ?? ZERO_SCORE;
    if (u.mantissa === 0 || v.mantissa === 0) return;
    const exponent = u.exponent + v.exponent;
    const band = Math.floor(exponent / BAND_SPAN);
    const scale = 2 ** (exponent - band * BAND_SPAN);
    twoProduct(u.mantissa, v.mantissa).forEach((part) => addInto(bands, band, part * scale));
  });
  return roundedSum(
    [...bands].flatMap(([band, { sum, carry }]): Piece[] => [
      [sum, band * BAND_SPAN],
      [carry, band * BAND_SPAN],
    ]),
  );
}

/** The entry from exact pieces where the budget still holds its rows, charged to it; else as bandedEntry. */
function chargedEntry(left: GramSide, right: GramSide, at: { j: number; l: number }, budget: PiecesBudget): number {
  if (budget.rows < left.rows.length) return bandedEntry(left, right, at.j, at.l);
  budget.rows -= left.rows.length;
  return piecesEntry(left, right, at.j, at.l);
}

/** Σᵢ left[i][j]·right[i][l]: by Dot2 on the two coordinates shifted by powers of two where each can share one and the
 *  shift back lands on a normal double, so only the restoring can round again; else as chargedEntry. */
function gramEntry(left: GramSide, right: GramSide, at: { j: number; l: number }, budget: PiecesBudget): number {
  const [u, v] = [left.shifted[at.j], right.shifted[at.l]];
  if (!u || !v) return chargedEntry(left, right, at, budget);
  const shifted = compensatedDot(u, v);
  const restored = timesPowerOfTwo(shifted, (left.shifts[at.j] ?? 0) + (right.shifts[at.l] ?? 0));
  return shifted === 0 || Math.abs(restored) >= SMALLEST_NORMAL ? restored : chargedEntry(left, right, at, budget);
}

/** Σᵢ ωᵢ uᵢuᵢᵀ times `factor`, the upper triangle summed with its roundings carried and mirrored: rows whose scores are
 *  parallel give a matrix of rank one to rounding, however many there are. Entries taken from exact pieces share
 *  PIECES_ROW_BUDGET rows, in order. */
export function weightedGram(rows: readonly ScaledNumber[][], weights: readonly number[], size: number, factor: number): number[][] {
  const [left, right] = [gramSide(weightedRows(rows, weights, factor), size), gramSide(rows, size)];
  const budget = { rows: PIECES_ROW_BUDGET };
  const upper = Array.from({ length: size }, (_, j) => Array.from({ length: size }, (_cell, l) => (l < j ? 0 : gramEntry(left, right, { j, l }, budget))));
  return upper.map((row, j) => row.map((value, l) => (l < j ? (upper[l]?.[j] ?? 0) : value)));
}

/** A weight of 1 for each of `count` rows. */
export const unitWeights = (count: number): number[] => Array.from({ length: count }, () => 1);
