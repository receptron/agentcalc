/**
 * CURVEFIT's default starts: each named model made linear by a change of variables and fitted by LINEST's
 * least squares, or, for an exponential, made linear by fixing its rate b at each of a ladder of rates and
 * keeping the best. Data a power's change cannot take (a y of mixed sign, an x at or below 0) start from 1s,
 * as scipy's curve_fit does without p0.
 */

import { CURVE_MODELS, type ModelName } from "./curvefit-models";
import { dot } from "./linear-algebra-math";
import { fitRegression } from "./linest-math";

// The logistic and Gompertz ceiling: this share of y's range above the largest y.
const LEVEL_MARGIN = 0.1;
// The exponential rates tried, as b times x's span, each way.
const EXPONENTIAL_RATES = [0.03, 0.1, 0.3, 1, 3, 10];
// A y at or below this share of the logistic or Gompertz ceiling is read as this share of it.
const FLOOR_SHARE = 0.01;

interface Line {
  slope: number;
  intercept: number;
}

/** The least-squares line of ys on xs. */
function lineOf(xs: number[], ys: number[]): Line {
  const fit = fitRegression({ ys, columns: [xs], byRows: false }, true);
  return { slope: fit.coefficients[0] ?? 0, intercept: fit.intercept };
}

/** Where `values` are least and most. */
const extent = (values: readonly number[]): { low: number; high: number } => ({
  low: values.reduce((least, value) => Math.min(least, value), Number.POSITIVE_INFINITY),
  high: values.reduce((most, value) => Math.max(most, value), Number.NEGATIVE_INFINITY),
});

const ones = (count: number): number[] => Array.from({ length: count }, () => 1);

const allPositive = (values: readonly number[]): boolean => values.every((value) => value > 0);

/** y = s·a·e^(b·x), s the sign all y share: ln|y| on x. */
function logLinearStart(xs: number[], ys: number[]): number[] | null {
  const sign = allPositive(ys) ? 1 : -1;
  const magnitudes = ys.map((y) => sign * y);
  if (!allPositive(magnitudes)) return null;
  const line = lineOf(xs, magnitudes.map(Math.log));
  return [sign * Math.exp(line.intercept), line.slope];
}

/** y = s·a·x^b, x above 0: ln|y| on ln x. */
function powerStart(xs: number[], ys: number[]): number[] | null {
  if (!allPositive(xs)) return null;
  const start = logLinearStart(xs.map(Math.log), ys);
  return start && [start[0] ?? 0, start[1] ?? 0];
}

/** The level LEVEL_MARGIN of y's range above its largest. */
function levelPast(ys: number[]): number {
  const { low, high } = extent(ys);
  return high + LEVEL_MARGIN * (high - low || Math.abs(high) || 1);
}

/** The ceiling just past the largest y for the logistic and Gompertz curves, and each y raised to at least FLOOR_SHARE
 *  of it, so a noisy y at or below 0 still has a logarithm; null when no y is above 0. */
function underCeiling(ys: number[]): { top: number; raised: number[] } | null {
  if (!ys.some((y) => y > 0)) return null;
  const top = levelPast(ys);
  return { top, raised: ys.map((y) => Math.max(y, FLOOR_SHARE * top)) };
}

/** The ceiling and the line through `linearised` of each raised y on x; null when no y is above 0. */
function lineUnderCeiling(xs: number[], ys: number[], linearised: (y: number, top: number) => number): { top: number; line: Line } | null {
  const level = underCeiling(ys);
  if (level === null) return null;
  return {
    top: level.top,
    line: lineOf(
      xs,
      level.raised.map((y) => linearised(y, level.top)),
    ),
  };
}

/** y = L / (1 + e^(−k·(x − x0))): ln(y / (L − y)) = k·x − k·x0 on x, L just past the largest y. */
function logisticStart(xs: number[], ys: number[]): number[] | null {
  const fit = lineUnderCeiling(xs, ys, (y, top) => Math.log(y / (top - y)));
  if (fit === null) return null;
  return fit.line.slope === 0 ? null : [fit.top, fit.line.slope, -fit.line.intercept / fit.line.slope];
}

/** y = a·e^(−b·e^(−c·x)): ln(−ln(y / a)) = ln b − c·x on x, a just past the largest y. */
function gompertzStart(xs: number[], ys: number[]): number[] | null {
  const fit = lineUnderCeiling(xs, ys, (y, top) => Math.log(-Math.log(y / top)));
  return fit === null ? null : [fit.top, Math.exp(fit.line.intercept), -fit.line.slope];
}

interface LadderFit {
  start: number[];
  sum: number;
}

/** y = a·e^(b·x) (+ c) at a fixed b is a line in e^(b·x): its a (and c) by least squares, and the sum of squares left. */
function exponentialAt(xs: number[], ys: number[], b: number, withOffset: boolean): LadderFit {
  const fit = fitRegression({ ys, columns: [xs.map((x) => Math.exp(b * x))], byRows: false }, withOffset);
  const a = fit.coefficients[0] ?? 0;
  return { start: withOffset ? [a, b, fit.intercept] : [a, b], sum: dot(fit.residuals, fit.residuals) };
}

/** y = a·e^(b·x) (+ c): b from a ladder of rates over x's span, each way, with its least-squares a (and c); the best fit. */
function ladderStart(xs: number[], ys: number[], withOffset: boolean): number[] | null {
  const { low, high } = extent(xs);
  if (!(high > low)) return null;
  const rates = EXPONENTIAL_RATES.flatMap((rate) => [rate, -rate]).map((rate) => rate / (high - low));
  const fits = rates.map((b) => exponentialAt(xs, ys, b, withOffset)).filter(({ start, sum }) => Number.isFinite(sum) && start.every(Number.isFinite));
  return fits.reduce<LadderFit | null>((best, fit) => (best === null || fit.sum < best.sum ? fit : best), null)?.start ?? null;
}

/** y = a·e^(b·x): ln|y| on x when every y has one sign, else the ladder (a y at 0 or of the other sign is noise about a decay to 0). */
const exponentialStart = (xs: number[], ys: number[]): number[] | null => logLinearStart(xs, ys) ?? ladderStart(xs, ys, false);

const LINEARISED: Readonly<Record<ModelName, (xs: number[], ys: number[]) => number[] | null>> = {
  exp: exponentialStart,
  exp_offset: (xs, ys) => ladderStart(xs, ys, true),
  power: powerStart,
  logistic: logisticStart,
  gompertz: gompertzStart,
};

/** The start for `model` over the data: the linearised fit, or 1s where it cannot be taken or is not finite. */
export function defaultStart(model: ModelName, xs: number[], ys: number[]): number[] {
  const start = LINEARISED[model](xs, ys);
  return start?.every(Number.isFinite) ? start : ones(CURVE_MODELS[model].names.length);
}
