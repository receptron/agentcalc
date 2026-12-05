/**
 * The additive Holt-Winters fit Excel's FORECAST.ETS family uses: α, β (and γ with a season) taken from
 * a fixed table of candidates by a squared error over a holdout, from a moving-average decomposition
 * with a least-squares trend. Ported from formulon's `src/eval/holt_winters.cpp` (Apache-2.0,
 * https://github.com/libraz/formulon), which reproduces Excel's recorded answers; every arithmetic step
 * is kept in its order, and products and quotients flush subnormal results to zero as there.
 */

const DBL_MIN = 2.2250738585072014e-308;
const DBL_MAX = Number.MAX_VALUE;
const DBL_EPSILON = Number.EPSILON;
const SSE_SCALE = 0.1;
const TRAINING_SHARE = 0.8;
const HOLDOUT_CAP_SHARE = 0.4;
const SHORT_SERIES = 10;
const MIN_HOLDOUT = 10;
const PAD_SEASONS = 7;
const PAD_POINTS_PER_PHASE = 4;
const FALLBACK_BETA = 0.001;
const TINY_RESULT = 3e-7;
const TINY_RESULT_DECADES = 3;
const TREND_DIVISOR = 6;

// [alpha, beta, gamma], ordered by gamma, then beta ascending, then alpha descending.
const SEASONAL_CANDIDATES: readonly (readonly [number, number, number])[] = [
  [0.751, 0.001, 0.001],
  [0.501, 0.001, 0.001],
  [0.251, 0.001, 0.001],
  [0.126, 0.001, 0.001],
  [0.998, 0.099, 0.001],
  [0.126, 0.125, 0.001],
  [0.998, 0.249, 0.001],
  [0.5, 0.25, 0.001],
  [0.251, 0.25, 0.001],
  [0.998, 0.499, 0.001],
  [0.501, 0.5, 0.001],
  [0.998, 0.749, 0.001],
  [0.751, 0.75, 0.001],
  [0.998, 0.899, 0.001],
  [0.833333, 0.0833333, 0.0833333],
  [0.166667, 0.0833333, 0.0833333],
  [0.833333, 0.75, 0.0833333],
  [0.9, 0.001, 0.099],
  [0.9, 0.899, 0.099],
  [0.002, 0.001, 0.125],
  [0.666667, 0.166667, 0.166667],
  [0.333333, 0.166667, 0.166667],
  [0.666667, 0.5, 0.166667],
  [0.75, 0.001, 0.249],
  [0.75, 0.749, 0.249],
  [0.251, 0.001, 0.25],
  [0.002, 0.001, 0.25],
  [0.5, 0.25, 0.25],
  [0.251, 0.25, 0.25],
  [0.5, 0.001, 0.499],
  [0.5, 0.499, 0.499],
  [0.002, 0.001, 0.5],
  [0.333333, 0.166667, 0.5],
  [0.25, 0.001, 0.749],
  [0.25, 0.249, 0.749],
  [0.002, 0.001, 0.75],
  [0.166667, 0.0833333, 0.75],
  [0.1, 0.001, 0.899],
  [0.1, 0.099, 0.899],
];

// [alpha, beta], ordered by beta ascending, then alpha descending.
const TREND_CANDIDATES: readonly (readonly [number, number])[] = [
  [0.9, 0.001],
  [0.75, 0.001],
  [0.5, 0.001],
  [0.25, 0.001],
  [0.126, 0.001],
  [0.1, 0.001],
  [0.002, 0.001],
  [0.833333, 0.0833333],
  [0.166667, 0.0833333],
  [0.998, 0.099],
  [0.1, 0.099],
  [0.126, 0.125],
  [0.666667, 0.166667],
  [0.333333, 0.166667],
  [0.998, 0.249],
  [0.25, 0.249],
  [0.5, 0.25],
  [0.998, 0.499],
  [0.5, 0.499],
  [0.666667, 0.5],
  [0.998, 0.749],
  [0.75, 0.749],
  [0.833333, 0.75],
  [0.998, 0.899],
  [0.9, 0.899],
];

/** The fitted model: its parameters, its error statistics, and the state after the last value
 *  ([level, trend, season slots…], the season slots a ring read from the last one down). */
export interface HoltWintersFit {
  alpha: number;
  beta: number;
  gamma: number;
  mae: number;
  rmse: number;
  mase: number;
  smape: number;
  /** The mean squared one-step error over the whole series. */
  sigma2: number;
  initialTrend: number;
  /** The season's length the recurrences use (at least 2). */
  period: number;
  state: number[];
}

const flush = (value: number): number => (value !== 0 && Math.abs(value) < DBL_MIN ? 0 : value);
export const mul = (left: number, right: number): number => flush(left * right);
const div = (left: number, right: number): number => flush(left / right);
export const roundAway = (value: number): number => (value >= 0 ? Math.floor(value + 0.5) : -Math.floor(-value + 0.5));
const at = (values: readonly number[], index: number): number => values[index] ?? 0;
const indices = (count: number): number[] => Array.from({ length: Math.max(count, 0) }, (_, index) => index);

/** Σ of the closed-form index sums for 1…n: [Σi, Σi²], each rounded half away from zero. */
function indexSums(count: number): [number, number] {
  const sumIndex = roundAway(div(mul(count + 1, count), 2));
  const sumSquares = roundAway(mul(mul(div(count, 3), count + 1), count + 0.5));
  return [sumIndex, sumSquares];
}

/** The least-squares slope of the first `count` values against 1…count, each less its season slot when
 *  `state` is given (period `period`). */
function olsSlope(values: readonly number[], count: number, state: readonly number[] | null, period: number): number {
  if (count === 1) return 0;
  const sums = indices(count).reduce(
    (acc, index) => {
      const value = state === null ? at(values, index) : at(values, index) - at(state, period + 1 - (index % period));
      return { sy: acc.sy + value, sxy: mul(index + 1, value) + acc.sxy };
    },
    { sy: 0, sxy: 0 },
  );
  const [sx, sxx] = indexSums(count);
  const denominator = mul(count, sxx) - mul(sx, sx);
  return div(mul(count, sums.sxy) - mul(sx, sums.sy), denominator);
}

interface Shape {
  /** The original length. */
  count: number;
  seasonal: boolean;
  /** The season's length the recurrences use (at least 2). */
  period: number;
  /** The state's length: level, trend and one slot per phase. */
  size: number;
}

const shapeOf = (count: number, season: number): Shape => {
  const period = Math.max(season, 2);
  return { count, seasonal: season > 1, period, size: period + 2 };
};

/** The slope each phase's first (up to four) values rise by per step, averaged over the phases. */
function phaseSlope(values: readonly number[], shape: Shape): number {
  const total = indices(shape.period).reduce((acc, phase) => {
    const phaseValues = indices(PAD_POINTS_PER_PHASE)
      .map((index) => phase + index * shape.period)
      .filter((position) => position < shape.count)
      .map((position) => at(values, position));
    return olsSlope(phaseValues, phaseValues.length, null, 0) + acc;
  }, 0);
  return div(div(total, shape.period), shape.period);
}

/** A short series extended by linear extrapolation (phase by phase with a season). */
function padded(values: readonly number[], shape: Shape): number[] {
  const { count, period } = shape;
  if (PAD_SEASONS * period < 2 * count) return [...values];
  const repeats = period > count ? period - count : 0;
  const extended = [...values, ...indices(repeats).map(() => at(values, count - 1))];
  const extra =
    repeats > 0 ? Math.max(Math.floor((PAD_SEASONS * period - 2 * count + 1) / 2) - repeats, 0) : Math.floor((PAD_SEASONS * period - 2 * count + 1) / 2);
  const slope = repeats > 0 ? 0 : shape.seasonal ? phaseSlope(values, shape) : olsSlope(values, count, null, 0);
  indices(extra).forEach((step) => {
    const phase = (step + count) % period;
    extended.push(mul(count + step - phase, slope) + at(extended, phase));
  });
  return extended;
}

/** How many of `length` points train the model; the rest are a holdout scored with the state frozen. */
function trainingLength(length: number, period: number): number {
  const trained = length > SHORT_SERIES ? Math.trunc(mul(TRAINING_SHARE, length)) : length;
  if (length === trained) return trained;
  const cap = Math.trunc(mul(HOLDOUT_CAP_SHARE, length));
  const holdout = Math.min(Math.max(length - trained, 2 * period, MIN_HOLDOUT), cap);
  return length - holdout;
}

/** The first values' 2m-point running means, one per position from 2m on (up to 5m points read). */
function runningMeans(values: readonly number[], period: number): number[] {
  const limit = Math.min(values.length, 5 * period);
  const window = 2 * period;
  const means: number[] = [];
  indices(limit).reduce((run, index) => {
    if (index < window) return run + at(values, index);
    means.push(div(run, window));
    return run - at(values, index - window) + at(values, index);
  }, 0);
  return means;
}

/** The season slots from a moving-average decomposition of the first seasons. */
function seasonalStart(values: readonly number[], shape: Shape, state: number[]): void {
  const { period } = shape;
  const means = runningMeans(values, period);
  const half = period - (period >> 1);
  indices(period).forEach((phase) => {
    const positions = indices(Math.ceil((means.length - phase) / period)).map((index) => phase + index * period);
    const total = positions.reduce((acc, position) => acc + at(values, position + (period >> 1) - 1) - at(means, position), 0);
    const slot = phase <= half ? half + 2 - phase : half + 2 - phase + period;
    state[slot] = div(total, positions.length);
  });
}

/** The season slots made to sum to zero, their mean moved into the level. */
function normalized(state: number[], shape: Shape): void {
  const mean = div(
    indices(shape.period).reduce((acc, index) => acc + at(state, 2 + index), 0),
    shape.period,
  );
  state[0] = at(state, 0) + mean;
  indices(shape.period).forEach((index) => {
    state[2 + index] = at(state, 2 + index) - mean;
  });
}

/** The state before the first value: level, least-squares trend, and season slots. */
function initialState(values: readonly number[], shape: Shape): number[] {
  const state = indices(shape.size).map(() => 0);
  state[0] = at(values, 0);
  if (shape.seasonal) {
    seasonalStart(values, shape, state);
    state[0] = at(state, 0) - at(state, shape.period + 1);
  }
  normalized(state, shape);
  state[1] = olsSlope(values, values.length, state, shape.period);
  state[0] = at(state, 0) - at(state, 1);
  return state;
}

interface Smoothing {
  alpha: number;
  beta: number;
  gamma: number;
}

/** One error correction of the state; the next season slot. */
function corrected(state: number[], error: number, smoothing: Smoothing, slot: number, size: number): number {
  state[0] = mul(error, smoothing.alpha) + at(state, 1) + at(state, 0);
  state[1] = mul(error, smoothing.beta) + at(state, 1);
  state[slot] = mul(error, smoothing.gamma) + at(state, slot);
  return slot === 2 ? size - 1 : slot - 1;
}

const oneStep = (state: readonly number[], slot: number): number => at(state, 0) + at(state, 1) + at(state, slot);

/** The scaled squared error of one candidate over the padded series, stopping once past `best`. */
function scaledError(values: readonly number[], start: readonly number[], smoothing: Smoothing, trained: number, best: number, size: number): number {
  const state = [...start];
  const threshold = div(best, SSE_SCALE);
  const run = { total: 0, slot: size - 1 };
  values.some((value, time) => {
    const error = value - oneStep(state, run.slot);
    run.total = mul(error, error) + run.total;
    if (run.total > threshold) return true;
    if (time < trained) run.slot = corrected(state, error, smoothing, run.slot, size);
    else {
      state[0] = at(state, 1) + at(state, 0);
      run.slot = run.slot - 1 <= 1 ? size - 1 : run.slot - 1;
    }
    return false;
  });
  return mul(run.total, SSE_SCALE);
}

const candidatesOf = (seasonal: boolean): Smoothing[] =>
  seasonal
    ? SEASONAL_CANDIDATES.map(([alpha, beta, gamma]) => ({ alpha, beta, gamma }))
    : TREND_CANDIDATES.map(([alpha, beta]) => ({ alpha, beta, gamma: DBL_EPSILON }));

/** The first candidate with the least scaled error (stopping at an exact zero). */
function searched(values: readonly number[], start: readonly number[], shape: Shape): Smoothing {
  const trained = trainingLength(values.length, shape.period);
  const search = { best: mul(DBL_MAX, SSE_SCALE), chosen: candidatesOf(shape.seasonal)[0] ?? { alpha: 0, beta: 0, gamma: 0 } };
  candidatesOf(shape.seasonal).some((candidate) => {
    const error = scaledError(values, start, candidate, trained, search.best, shape.size);
    if (!(error < search.best)) return false;
    search.best = error;
    search.chosen = candidate;
    return search.best === 0;
  });
  return search.chosen;
}

interface Totals {
  trendSum: number;
  trendSquares: number;
  naive: number;
  squaredAll: number;
  absolute: number;
  squared: number;
  symmetric: number;
  slot: number;
}

/** Adds one value's errors to the totals: whole-series, training-part naive, and holdout errors. */
function tallied(totals: Totals, value: number, previous: number, forecast: number, time: number, limits: { trained: number; count: number }): void {
  const error = value - forecast;
  totals.squaredAll = mul(error, error) + totals.squaredAll;
  const scored = time >= limits.trained || limits.trained === limits.count;
  if (time !== 0 && (time < limits.trained || limits.trained === limits.count)) totals.naive = Math.abs(value - previous) + totals.naive;
  if (!scored) return;
  if (error !== 0) {
    totals.absolute = Math.abs(error) + totals.absolute;
    totals.squared = mul(error, error) + totals.squared;
  }
  if (!(forecast === 0 && value === 0)) totals.symmetric = Math.abs(div(error, Math.abs(forecast) + Math.abs(value))) + totals.symmetric;
}

/** The chosen parameters run over the original values, with the trend's late totals and the errors. */
function finalRun(
  values: readonly number[],
  start: readonly number[],
  smoothing: Smoothing,
  shape: Shape,
): { state: number[]; totals: Totals; trained: number } {
  const state = [...start];
  const trained = trainingLength(shape.count, shape.period);
  const half = shape.count > SHORT_SERIES ? shape.count >> 1 : 0;
  const totals: Totals = { trendSum: 0, trendSquares: 0, naive: 0, squaredAll: 0, absolute: 0, squared: 0, symmetric: 0, slot: shape.size - 1 };
  indices(shape.count).forEach((time) => {
    const forecast = oneStep(state, totals.slot);
    const value = at(values, time);
    totals.slot = corrected(state, value - forecast, smoothing, totals.slot, shape.size);
    if (time > half) {
      totals.trendSum = at(state, 1) + totals.trendSum;
      totals.trendSquares = mul(at(state, 1), at(state, 1)) + totals.trendSquares;
    }
    tallied(totals, value, at(values, time - 1), forecast, time, { trained, count: shape.count });
  });
  return { state, totals, trained };
}

/** The season slots turned so that the last one is the next one used. */
function rotated(state: number[], slot: number, shape: Shape): void {
  if (slot === shape.size - 1) return;
  const old = state.slice(2, 2 + shape.period);
  old.forEach((value, index) => {
    const position = shape.size - slot + 1 + index;
    state[position > shape.size - 1 ? (position % shape.size) + 2 : position] = value;
  });
}

/** Whether the late trend is too unsteady to keep: zero mean, or a coefficient of variation above 1. */
function trendUnsteady(totals: Totals, count: number): boolean {
  const kept = count > SHORT_SERIES ? count >> 1 : count;
  const mean = div(totals.trendSum, kept);
  const spread = Math.abs(div(totals.trendSquares - div(mul(totals.trendSum, totals.trendSum), kept - 1), kept - 1));
  const deviation = kept > 1 ? Math.sqrt(spread) : 0;
  const variation = mean !== 0 ? Math.abs(div(deviation, mean)) : 0;
  return mean === 0 || variation > 1;
}

/** The fitted model of `values` with a season of `season` points (1 for none); null with fewer than two values. */
export function fitHoltWintersExcel(values: readonly number[], season: number): HoltWintersFit | null {
  if (values.length < 2) return null;
  const shape = shapeOf(values.length, season);
  const extended = padded(values, shape);
  const start = initialState(extended, shape);
  const smoothing = searched(extended, start, shape);
  const { state, totals, trained } = finalRun(extended, start, smoothing, shape);
  rotated(state, totals.slot, shape);
  const unsteady = trendUnsteady(totals, shape.count);
  if (unsteady) {
    state[0] = at(values, shape.count - 1) - at(state, 2);
    state[1] = at(start, 1);
  }
  normalized(state, shape);
  return withStatistics({ ...smoothing, beta: unsteady ? FALLBACK_BETA : smoothing.beta }, totals, trained, shape, { state, initialTrend: at(start, 1) });
}

function withStatistics(smoothing: Smoothing, totals: Totals, trained: number, shape: Shape, model: { state: number[]; initialTrend: number }): HoltWintersFit {
  const naive = div(totals.naive, trained - 1);
  const scoredCount = shape.count - (trained !== shape.count ? trained : 0);
  const mae = div(totals.absolute, scoredCount);
  return {
    ...smoothing,
    sigma2: div(totals.squaredAll, shape.count),
    mae,
    rmse: Math.sqrt(div(totals.squared, scoredCount)),
    smape: div(mul(totals.symmetric, 2), scoredCount),
    mase: naive !== 0 ? div(mae, naive) : 0,
    initialTrend: model.initialTrend,
    period: shape.period,
    state: model.state,
  };
}

/** The forecast `steps` whole steps after the last value (0 or less reaches back into the series). */
export function forecastSteps(fit: HoltWintersFit, steps: number): number {
  const period = fit.period;
  const ahead = steps >= 1 ? steps : steps + period * (Math.floor(-steps / period) + 1);
  const slot = fit.state.length - 1 - ((ahead - 1) % period);
  return mul(steps, at(fit.state, 1)) + at(fit.state, 0) + at(fit.state, slot);
}

/** A forecast that is rounding noise next to the initial trend, as 0. */
export function zeroIfNegligible(fit: HoltWintersFit, result: number): number {
  const magnitude = Math.abs(result);
  if (result === 0 || magnitude >= TINY_RESULT || magnitude >= Math.abs(fit.initialTrend)) return result;
  const ratio = Math.abs(fit.initialTrend) / magnitude;
  const finite = Number.isFinite(ratio) && ratio >= DBL_MIN ? ratio : 0;
  return Math.abs(Math.log10(finite)) >= TINY_RESULT_DECADES ? 0 : result;
}

/** The forecast error's variance `steps` (a whole number, 1 or more) steps after the last value. */
export function varianceAtStep(fit: HoltWintersFit, steps: number): number {
  if (steps === 1) return fit.sigma2;
  const { alpha, beta, gamma, period } = fit;
  const seasons = Math.floor((steps - 1) / period);
  const trendTerm = div(mul(mul(mul(steps, 2 * steps - 1), beta), beta), TREND_DIVISOR);
  const base = 1 + mul(mul(mul(steps, alpha), beta) + trendTerm + mul(alpha, alpha), steps - 1);
  const seasonal = mul(mul(mul(2, alpha) + (mul(mul(seasons + 1, period), beta) + gamma), gamma), seasons);
  return mul(seasonal + base, fit.sigma2);
}
