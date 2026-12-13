/**
 * SMOOTHSPLINE, as scipy's make_smoothing_spline(x, y, lam=…) answers it: the natural cubic spline g that
 * minimises Σ (yᵢ − g(xᵢ))² + lam·∫ g''². It is found in Reinsch's form (Green and Silverman, ch. 2):
 * with Q the second differences over the knots and R the band of ∫ products of the hat functions,
 * (R + lam·QᵀQ) γ = Qᵀy gives the second derivatives γ inside, and g = y − lam·Qγ the fitted values. Left
 * out, lam minimises scipy's generalised cross-validation score (Σ(y − g)²/n) / (1 − tr A/n)² over
 * [0, n] by scipy's bounded minimiser; tr A needs only the central bands of (R + lam·QᵀQ)⁻¹, which
 * Hutchinson and de Hoog's recursion gives from its LDLᵀ factors. Past the known x the end pieces
 * extend, as scipy's BSpline does. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { boundedMinimum } from "./brent-minimize-math";
import { knownPointsError, pieceAt, widths } from "./interpolation-math";
import type { KnownPoints } from "./knownPoints";

// make_smoothing_spline needs this many points, and its minimiser's absolute tolerance on lam.
const FEWEST_POINTS = 5;
const LAM_TOLERANCE = 1e-5;
const SIXTH = 6;
const THIRD = 3;

/** A symmetric five-band matrix: the diagonal and the first and second bands above it. */
interface Pentadiagonal {
  diagonal: number[];
  first: number[];
  second: number[];
}

export interface SmoothingSpline {
  xs: readonly number[];
  /** The fitted value at each known x. */
  fitted: number[];
  /** The second derivative at each known x, 0 at both ends. */
  curvature: number[];
  lam: number;
}

const at = (values: readonly number[], index: number): number => values[index] ?? 0;

/** Column c of Q (the knot c + 1 inside): its three entries, at rows c, c + 1 and c + 2. */
const qColumn = (h: readonly number[], c: number): [number, number, number] => [1 / at(h, c), -1 / at(h, c) - 1 / at(h, c + 1), 1 / at(h, c + 1)];

/** QᵀQ, whose band two holds where two columns of Q share a row. */
function qTq(h: readonly number[], size: number): Pentadiagonal {
  const columns = Array.from({ length: size }, (_, c) => qColumn(h, c));
  const column = (c: number): [number, number, number] => columns[c] ?? [0, 0, 0];
  return {
    diagonal: columns.map(([a, b, c]) => a * a + b * b + c * c),
    first: columns.map(([, b, c], i) => b * column(i + 1)[0] + c * column(i + 1)[1]),
    second: columns.map(([, , c], i) => c * column(i + 2)[0]),
  };
}

/** R + lam·QᵀQ, R being tridiagonal with (hᵢ + hᵢ₊₁)/3 on its diagonal and hᵢ₊₁/6 beside it. */
function penalised(h: readonly number[], band: Pentadiagonal, lam: number): Pentadiagonal {
  return {
    diagonal: band.diagonal.map((value, c) => (at(h, c) + at(h, c + 1)) / THIRD + lam * value),
    first: band.first.map((value, c) => at(h, c + 1) / SIXTH + lam * value),
    second: band.second.map((value) => lam * value),
  };
}

interface Factors {
  /** D of LDLᵀ, and L's two bands below its unit diagonal. */
  d: number[];
  l1: number[];
  l2: number[];
}

/** The LDLᵀ factors of a symmetric positive definite five-band matrix. */
function factored({ diagonal, first, second }: Pentadiagonal): Factors {
  const [d, l1, l2]: number[][] = [[], [], []];
  diagonal.forEach((value, i) => {
    d[i] = value - at(l1, i - 1) ** 2 * at(d, i - 1) - at(l2, i - 2) ** 2 * at(d, i - 2);
    l1[i] = (at(first, i) - at(l2, i - 1) * at(l1, i - 1) * at(d, i - 1)) / at(d, i);
    l2[i] = at(second, i) / at(d, i);
  });
  return { d, l1, l2 };
}

/** The solution of LDLᵀz = rhs. */
function solved({ d, l1, l2 }: Factors, rhs: readonly number[]): number[] {
  const forward: number[] = [];
  rhs.forEach((value, i) => (forward[i] = value - at(l1, i - 1) * at(forward, i - 1) - at(l2, i - 2) * at(forward, i - 2)));
  const scaled = forward.map((value, i) => value / at(d, i));
  const back: number[] = [];
  scaled.toReversed().forEach((value, k) => {
    const i = scaled.length - 1 - k;
    back[i] = value - at(l1, i) * at(back, i + 1) - at(l2, i) * at(back, i + 2);
  });
  return back;
}

/** The central five bands of the inverse, by Hutchinson and de Hoog's recursion from the last row up. */
function inverseBands({ d, l1, l2 }: Factors): Pentadiagonal {
  const [diagonal, first, second]: number[][] = [[], [], []];
  d.toReversed().forEach((pivot, k) => {
    const i = d.length - 1 - k;
    second[i] = -at(l1, i) * at(first, i + 1) - at(l2, i) * at(diagonal, i + 2);
    first[i] = -at(l1, i) * at(diagonal, i + 1) - at(l2, i) * at(first, i + 1);
    diagonal[i] = 1 / pivot - at(l1, i) * at(first, i) - at(l2, i) * at(second, i);
  });
  return { diagonal, first, second };
}

/** tr(S·B) for symmetric five-band S and B. */
const bandTrace = (s: Pentadiagonal, b: Pentadiagonal): number =>
  s.diagonal.reduce((sum, value, i) => sum + value * at(b.diagonal, i) + 2 * at(s.first, i) * at(b.first, i) + 2 * at(s.second, i) * at(b.second, i), 0);

/** Qᵀy: each inside knot's change of slope. */
const slopeChanges = (h: readonly number[], ys: readonly number[]): number[] =>
  h.slice(1).map((width, c) => (at(ys, c + 2) - at(ys, c + 1)) / width - (at(ys, c + 1) - at(ys, c)) / at(h, c));

/** Qγ, at every known x. */
const qTimes = (h: readonly number[], gamma: readonly number[], n: number): number[] =>
  Array.from({ length: n }, (_, row) =>
    [row - 2, row - 1, row].reduce((sum, c) => sum + (c >= 0 && c < gamma.length ? (qColumn(h, c)[row - c] ?? 0) * at(gamma, c) : 0), 0),
  );

interface Fit {
  gamma: number[];
  residual: number[];
  factors: Factors;
}

function fitAt(h: readonly number[], points: KnownPoints, band: Pentadiagonal, lam: number): Fit {
  const factors = factored(penalised(h, band, lam));
  const gamma = solved(factors, slopeChanges(h, points.ys));
  return { gamma, residual: qTimes(h, gamma, points.ys.length).map((value) => lam * value), factors };
}

/** scipy's GCV score at lam: the mean squared residual over (1 − tr A/n)², with tr A = n − lam·tr(M⁻¹QᵀQ). */
function gcvScore(h: readonly number[], points: KnownPoints, band: Pentadiagonal, lam: number): number {
  const n = points.ys.length;
  const { residual, factors } = fitAt(h, points, band, lam);
  const meanSquare = residual.reduce((sum, value) => sum + value * value, 0) / n;
  return meanSquare / ((lam * bandTrace(inverseBands(factors), band)) / n) ** 2;
}

/** scipy's GCV score of the smoothing spline through the known points at lam (at least five, x rising strictly). */
export function gcvScoreAt(points: KnownPoints, lam: number): number {
  const h = widths(points.xs);
  return gcvScore(h, points, qTq(h, points.xs.length - 2), lam);
}

/** The smoothing spline through the known points at lam, or at the lam GCV picks when lam is undefined. */
export function smoothingSpline(points: KnownPoints, lam?: number): SmoothingSpline | SpreadsheetError {
  const error = knownPointsError(points, FEWEST_POINTS);
  if (error) return error;
  if (lam !== undefined && !(lam >= 0)) return NUM_ERROR;
  const h = widths(points.xs);
  const band = qTq(h, points.xs.length - 2);
  const chosen = lam ?? boundedMinimum((value) => gcvScore(h, points, band, value), 0, points.xs.length, LAM_TOLERANCE);
  if (isSpreadsheetErrorValue(chosen)) return chosen;
  const settled = typeof chosen === "number" ? chosen : chosen.x;
  const { gamma, residual } = fitAt(h, points, band, settled);
  const fitted = points.ys.map((y, i) => y - at(residual, i));
  return fitted.every(Number.isFinite) ? { xs: points.xs, fitted, curvature: [0, ...gamma, 0], lam: settled } : NUM_ERROR;
}

/** The spline at x: the cubic of the piece holding x, the end pieces extended past the known x. */
export function smoothingSplineAt({ xs, fitted, curvature }: SmoothingSpline, x: number): number {
  const i = pieceAt(xs, x);
  const [left, right] = [at(xs, i), at(xs, i + 1)];
  const [width, a, b] = [right - left, x - left, right - x];
  const line = (a * at(fitted, i + 1) + b * at(fitted, i)) / width;
  return line - ((a * b) / SIXTH) * ((1 + a / width) * at(curvature, i + 1) + (1 + b / width) * at(curvature, i));
}
