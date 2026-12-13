/**
 * NMF: a non-negative table X ≈ W·H with W and H non-negative, as scikit-learn's NMF(init="nndsvd",
 * solver="cd") fits it: NNDSVD's start from the thin SVD (exact here, where scikit-learn's randomized SVD is
 * exact only for small tables), then coordinate descent on W and H in turn until the projected gradient's
 * violation falls to a share of the first sweep's. A table whose largest entry reaches 2^602 is worked shifted
 * down by a power of four, so that no product overflows, and shifted back.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { alignedRows, type CompleteRows } from "./completeRows";
import { halfScaleExponent } from "./equilibration";
import { dot, euclidean, shiftedMatrix, transpose } from "./linear-algebra-math";
import { finiteOrNum, type Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { singularValueDecomposition } from "./svd-math";

export type NmfPart = "weights" | "components" | "reconstruction_error";
export const NMF_PARTS: readonly NmfPart[] = ["weights", "components", "reconstruction_error"];

// scikit-learn's NMF defaults: the bound on sweeps, and the violation's share of the first sweep's that stops them.
const MAX_SWEEPS = 200;
const VIOLATION_TOLERANCE = 1e-4;
// _initialize_nmf's eps: entries of the start below it are set to 0.
const START_FLOOR = 1e-6;
// Section products this close, as a share of the larger, are a tie: a symmetric table's u = -v makes them equal
// but for rounding, which alone decides scikit-learn's pick.
const TIE_SHARE = 1e-12;
// Half the binary exponent of the largest entry the descent works on unshifted: factors near 2^300 keep every
// product below 2^1000 or so, and every sum of them below the largest number.
const UNSHIFTED_HALF_EXPONENT = 300;

interface Factors {
  /** rows × components. */
  w: Matrix;
  /** columns × components: H transposed, as the descent holds it. */
  ht: Matrix;
}

const squareRootLength = (values: readonly number[]): number => Math.sqrt(dot(values, values));
const positivePart = (values: readonly number[]): number[] => values.map((value) => Math.max(value, 0));
const negativePart = (values: readonly number[]): number[] => values.map((value) => Math.abs(Math.min(value, 0)));

interface StartPair {
  w: number[];
  h: number[];
}

/** NNDSVD's pair after the first: of the singular vectors' positive and negative sections, the pair whose lengths
 *  multiply to more (the negative one on a tie within rounding, as scikit-learn's strict comparison takes an
 *  exact tie), each made unit and scaled by √(σ · that product); zeros when both products are 0, where
 *  scikit-learn divides 0 by 0. */
function sectionPair(u: readonly number[], v: readonly number[], value: number): StartPair {
  const sections = [
    [positivePart(u), positivePart(v)],
    [negativePart(u), negativePart(v)],
  ].map(([x = [], y = []]) => ({ x, y, xLength: squareRootLength(x), yLength: squareRootLength(y) }));
  const [positive, negative] = sections;
  if (!positive || !negative) return { w: [], h: [] };
  const [positiveProduct, negativeProduct] = [positive.xLength * positive.yLength, negative.xLength * negative.yLength];
  const chosen = positiveProduct - negativeProduct > TIE_SHARE * Math.max(positiveProduct, negativeProduct) ? positive : negative;
  const product = chosen.xLength * chosen.yLength;
  if (product === 0) return { w: u.map(() => 0), h: v.map(() => 0) };
  const scale = Math.sqrt(value * product);
  return { w: chosen.x.map((entry) => scale * (entry / chosen.xLength)), h: chosen.y.map((entry) => scale * (entry / chosen.yLength)) };
}

/** NNDSVD's start from the table's SVD, entries below the floor set to 0; #NUM! when the SVD does not settle. */
function nndsvdStart(rows: Matrix, count: number, floor: number): Factors | SpreadsheetError {
  const svd = singularValueDecomposition(rows);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const uColumns = transpose(svd.u);
  const vColumns = transpose(svd.v);
  const pairs = Array.from({ length: count }, (_, j): StartPair => {
    const [u = [], v = [], value = 0] = [uColumns[j], vColumns[j], svd.values[j]];
    if (j > 0) return sectionPair(u, v, value);
    const root = Math.sqrt(value);
    return { w: u.map((entry) => root * Math.abs(entry)), h: v.map((entry) => root * Math.abs(entry)) };
  });
  const floored = (columns: Matrix): Matrix => transpose(columns).map((row) => row.map((entry) => (entry < floor ? 0 : entry)));
  return { w: floored(pairs.map(({ w }) => w)), ht: floored(pairs.map(({ h }) => h)) };
}

interface RowSweep {
  row: number[];
  /** Each component's |projected gradient| before its step. */
  violations: number[];
}

/** One row's components stepped in order, each from the row as its earlier components left it: Newton's step
 *  on the quadratic, clipped at 0 (_update_cdnmf_fast). */
function sweptRow(start: readonly number[], gram: Matrix, target: readonly number[]): RowSweep {
  const row = [...start];
  const violations = gram.map((gramRow, t) => {
    const gradient = gramRow.reduce((sum, entry, r) => sum + entry * (row[r] ?? 0), -(target[t] ?? 0));
    const current = row[t] ?? 0;
    const projected = current === 0 ? Math.min(0, gradient) : gradient;
    const curvature = gramRow[t] ?? 0;
    if (curvature !== 0) row[t] = Math.max(current - gradient / curvature, 0);
    return Math.abs(projected);
  });
  return { row, violations };
}

interface Sweep {
  rows: Matrix;
  violation: number;
}

/** One sweep of `rows` (one factor) against `other` for `data` ≈ rows · otherᵀ; the violation summed component by
 *  component, as scikit-learn sums it. */
function sweep(data: Matrix, rows: Matrix, other: Matrix): Sweep {
  const otherColumns = transpose(other);
  const gram = otherColumns.map((left) => otherColumns.map((right) => dot(left, right)));
  const swept = rows.map((row, i) =>
    sweptRow(
      row,
      gram,
      otherColumns.map((column) => dot(data[i] ?? [], column)),
    ),
  );
  const violation = gram.reduce((total, _row, t) => swept.reduce((sum, { violations }) => sum + (violations[t] ?? 0), total), 0);
  return { rows: swept.map(({ row }) => row), violation };
}

/** W then H swept until the violation falls to the tolerance's share of the first sweep's, or it was 0, or
 *  the bound; running out of sweeps still answers, as scikit-learn answers with a warning. */
function descended(rows: Matrix, start: Factors): Factors {
  const columns = transpose(rows);
  const state = { factors: start, first: 0 };
  Array.from({ length: MAX_SWEEPS }).some((_, index) => {
    const onW = sweep(rows, state.factors.w, state.factors.ht);
    const onH = sweep(columns, state.factors.ht, onW.rows);
    state.factors = { w: onW.rows, ht: onH.rows };
    const violation = onW.violation + onH.violation;
    if (index === 0) state.first = violation;
    return state.first === 0 || violation / state.first <= VIOLATION_TOLERANCE;
  });
  return state.factors;
}

interface NmfFit extends Factors {
  /** ‖X − W·Hᵀ‖, Frobenius. */
  error: number;
}

/** One residual entry X − (W·Hᵀ): taken on the shifted table and shifted back when the shift kept the entry exactly,
 *  so a reconstruction past the largest number does not overflow; else against the entry as given, so one the
 *  shift took below the smallest number still counts. */
function residualEntry(value: number, shiftedValue: number, shiftedProduct: number, half: number): number {
  if (timesPowerOfTwo(shiftedValue, 2 * half) === value) return timesPowerOfTwo(shiftedValue - shiftedProduct, 2 * half);
  return value - timesPowerOfTwo(shiftedProduct, 2 * half);
}

/** ‖X − W·Hᵀ‖ from the shifted factors, Frobenius, scaled so no square overflows or underflows. */
const residualLength = (rows: Matrix, shifted: Matrix, { w, ht }: Factors, half: number): number =>
  euclidean(rows.flatMap((row, i) => row.map((value, j) => residualEntry(value, shifted[i]?.[j] ?? 0, dot(w[i] ?? [], ht[j] ?? []), half))));

/** The factors of a table: #NUM! for a negative number, a count past min(rows, columns), or an answer past the
 *  largest number. A table whose largest entry reaches 2^602 is shifted down by 4^-h, bringing it into [2^600, 2^602),
 *  the start floor by 2^-h with it, and W and H shifted back by 2^h: every step of the descent scales exactly, but a
 *  factor entry below 2^(h - 1074) is lost to the shift. Smaller tables are worked as given, as scikit-learn works them. */
export function nmfFit(rows: Matrix, count: number): NmfFit | SpreadsheetError {
  if (rows.some((row) => row.some((value) => value < 0))) return NUM_ERROR;
  if (count < 1 || count > Math.min(rows.length, rows[0]?.length ?? 0)) return NUM_ERROR;
  const half = Math.max(0, halfScaleExponent(rows.flat()) - UNSHIFTED_HALF_EXPONENT);
  const shifted = shiftedMatrix(rows, -2 * half);
  const start = nndsvdStart(shifted, count, timesPowerOfTwo(START_FLOOR, -half));
  if (isSpreadsheetErrorValue(start)) return start;
  const factors = descended(shifted, start);
  const fit = {
    w: shiftedMatrix(factors.w, half),
    ht: shiftedMatrix(factors.ht, half),
    error: residualLength(rows, shifted, factors, half),
  };
  const finite = finiteOrNum([...fit.w, ...fit.ht, [fit.error]]);
  return isSpreadsheetErrorValue(finite) ? finite : fit;
}

export interface NmfRequest {
  data: CompleteRows;
  /** Truncated already. */
  count: number;
  part: NmfPart;
}

/** NMF's answer for the part asked: W aligned with the table's rows, H as components × columns, or the error. */
export function nmfTable({ data, count, part }: NmfRequest): CellArray | SpreadsheetError {
  const fit = nmfFit(data.rows, count);
  if (isSpreadsheetErrorValue(fit)) return fit;
  if (part === "weights") return alignedRows(fit.w, data, count);
  return part === "components" ? transpose(fit.ht) : [[fit.error]];
}
