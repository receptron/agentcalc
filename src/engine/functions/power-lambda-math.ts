/**
 * The maximum-likelihood lambda of BOXCOX and YEOJOHNSON, which scipy finds with Brent's method on
 * boxcox_llf and yeojohnson_llf. A golden-section search over scipy's bracket or bounds finds the peak
 * as closely as the likelihood's own rounding allows (about 1e-8); the root of the likelihood's slope
 * near it then places lambda to within rounding of the slope, closer than scipy's tolerance.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { boxcoxLogLikelihood, yeojohnsonLogLikelihood } from "./power-transforms-math";

/** scipy brackets Box-Cox's lambda from (-2, 2). */
const BOXCOX_BRACKET: [number, number] = [-2, 2];
const GOLDEN = (Math.sqrt(5) - 1) / 2;
const GROWTH = 2 + GOLDEN;
const MAX_BRACKET_STEPS = 200;
const PEAK_TOLERANCE = 1e-12;
const MAX_SEARCH_STEPS = 400;
/** The slope's root is sought this far either side of the peak at first, widening by SLOPE_WIDENING. */
const SLOPE_REACH = 1e-6;
const SLOPE_WIDENING = 4;
const MAX_WIDENINGS = 20;
const MAX_BISECTIONS = 200;
/** Below this |w| the series for g(w) is used, where w·e^w − expm1(w) cancels. */
const SERIES_BELOW = 0.5;
const SERIES_TERMS = 20;

type Likelihood = (lambda: number) => number;

/** Grow [a, b] uphill by golden steps until f falls past the far end. */
function bracketMaximum(f: Likelihood, [start, end]: [number, number]): [number, number] | undefined {
  const [low, high] = f(start) > f(end) ? [end, start] : [start, end];
  const step = (from: number, to: number, steps: number): [number, number] | undefined => {
    const next = to + GROWTH * (to - from);
    if (f(next) <= f(to)) return [from, next];
    return steps >= MAX_BRACKET_STEPS ? undefined : step(to, next, steps + 1);
  };
  return step(low, high, 0);
}

/** Golden-section search for the maximum of f between a and b. */
function goldenMaximum(f: Likelihood, [a, b]: [number, number]): number {
  const narrow = (low: number, high: number, steps: number): number => {
    if (Math.abs(high - low) <= PEAK_TOLERANCE * Math.max(1, Math.abs(low + high) / 2) || steps >= MAX_SEARCH_STEPS) return (low + high) / 2;
    const [left, right] = [high - GOLDEN * (high - low), low + GOLDEN * (high - low)];
    return f(left) >= f(right) ? narrow(low, right, steps + 1) : narrow(left, high, steps + 1);
  };
  return narrow(Math.min(a, b), Math.max(a, b), 0);
}

/** g's Taylor coefficients about 0: (j + 1)/(j + 2)! for the power w^j. */
const SERIES_COEFFICIENTS = Array.from({ length: SERIES_TERMS }, (_, j) => j).map(
  (j) => (j + 1) / Array.from({ length: j + 2 }, (_, at) => at + 1).reduce((product, factor) => product * factor, 1),
);

/** g(w) = (w·e^w − expm1(w))/w², so that d/dλ of expm1(λL)/λ is L²·g(λL); g(0) = 1/2. */
const slopeFactor = (w: number): number =>
  Math.abs(w) >= SERIES_BELOW
    ? (w * Math.exp(w) - Math.expm1(w)) / (w * w)
    : SERIES_COEFFICIENTS.reduceRight((total, coefficient) => total * w + coefficient, 0);

/** One value's part of a power transform: y = sign·expm1(rate·log)/rate (sign·log at rate 0). */
interface PowerTerm {
  log: number;
  rate: number;
  sign: number;
}

const mean = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0) / values.length;
const covariance = (a: readonly number[], b: readonly number[]): number => {
  const [meanA, meanB] = [mean(a), mean(b)];
  return mean(a.map((value, at) => (value - meanA) * ((b[at] ?? 0) - meanB)));
};

/** cov(y, dy/dλ)/var(y) from y = sign·expm1(w)/rate and dy/dλ = L²·g(w), w = rate·L: exact while every |w| is small. */
function directRatio(terms: readonly PowerTerm[]): number {
  const ys = terms.map(({ log, rate, sign }) => (rate === 0 ? sign * log : (sign * Math.expm1(rate * log)) / rate));
  const derivatives = terms.map(({ log, rate }) => log * log * slopeFactor(rate * log));
  return covariance(ys, derivatives) / covariance(ys, ys);
}

/**
 * The same ratio when every term shares sign and rate and some |w| is large: y and dy/dλ =
 * (e^w·(w − 1) + 1)/rate² less their constants and scaled by e^{−m} (m the largest w), so values
 * close together keep their digits and nothing overflows: sign·cov(E, F)/(rate·var(E)) with
 * E = expm1(w − m), F = e^{w − m}·(w − 1).
 */
function shiftedRatio(terms: readonly PowerTerm[], { rate, sign }: PowerTerm): number {
  const exponents = terms.map(({ log }) => rate * log);
  const largest = Math.max(...exponents);
  const shifted = exponents.map((w) => Math.expm1(w - largest));
  const slopes = exponents.map((w) => Math.exp(w - largest) * (w - 1));
  return (sign * covariance(shifted, slopes)) / (rate * covariance(shifted, shifted));
}

/** n·cov(y, dy/dλ)/var(y), the variance term of the likelihood's slope. */
function varianceSlope(terms: readonly PowerTerm[]): number {
  const [first] = terms;
  const shared = first !== undefined && first.rate !== 0 && terms.every(({ sign, rate }) => sign === first.sign && rate === first.rate);
  const large = terms.some(({ log, rate }) => Math.abs(rate * log) >= 1);
  return terms.length * (shared && large ? shiftedRatio(terms, first) : directRatio(terms));
}

/** The likelihood's slope at lambda: the Jacobian's Σ log less the variance term. */
type Slope = (lambda: number) => number;

/** Box-Cox's terms: log x at rate λ. */
const boxcoxTerms = (values: readonly number[], lambda: number): PowerTerm[] => values.map((value) => ({ log: Math.log(value), rate: lambda, sign: 1 }));

/** Yeo-Johnson's terms: log1p(x) at rate λ for x ≥ 0, log1p(−x) at rate 2 − λ, sign −1, below. */
const yeojohnsonTerms = (values: readonly number[], lambda: number): PowerTerm[] =>
  values.map((value) => (value >= 0 ? { log: Math.log1p(value), rate: lambda, sign: 1 } : { log: Math.log1p(-value), rate: 2 - lambda, sign: -1 }));

const boxcoxSlope =
  (values: readonly number[]): Slope =>
  (lambda) =>
    values.reduce((total, value) => total + Math.log(value), 0) - varianceSlope(boxcoxTerms(values, lambda));

const yeojohnsonSlope =
  (values: readonly number[]): Slope =>
  (lambda) =>
    values.reduce((total, value) => total + Math.sign(value) * Math.log1p(Math.abs(value)), 0) - varianceSlope(yeojohnsonTerms(values, lambda));

/** A step around the peak where the slope falls from above 0 to below it, or undefined. */
function slopeBracket(slope: Slope, peak: number): [number, number] | undefined {
  const widen = (reach: number, steps: number): [number, number] | undefined => {
    const [low, high] = [peak - reach, peak + reach];
    if (slope(low) > 0 && slope(high) < 0) return [low, high];
    return steps >= MAX_WIDENINGS ? undefined : widen(reach * SLOPE_WIDENING, steps + 1);
  };
  return widen(SLOPE_REACH * Math.max(1, Math.abs(peak)), 0);
}

/** The slope's root near the peak by bisection, or the peak where the slope gives no bracket (rounding, overflow). */
function refinePeak(slope: Slope, peak: number): number {
  const bracket = slopeBracket(slope, peak);
  if (!bracket) return peak;
  const bisect = (low: number, high: number, steps: number): number => {
    const middle = (low + high) / 2;
    if (middle <= low || middle >= high || steps >= MAX_BISECTIONS) return middle;
    return slope(middle) > 0 ? bisect(middle, high, steps + 1) : bisect(low, middle, steps + 1);
  };
  return bisect(...bracket, 0);
}

/** Box-Cox's maximum-likelihood lambda: #NUM! for a value not above 0, #DIV/0! for fewer than two values or constant data (scipy raises). */
export function boxcoxLambda(values: readonly number[]): number | SpreadsheetError {
  if (values.some((value) => !(value > 0) || !Number.isFinite(value))) return NUM_ERROR;
  if (values.length < 2 || values.every((value) => value === values[0])) return DIV_ZERO_ERROR;
  const likelihood: Likelihood = (lambda) => boxcoxLogLikelihood(values, lambda);
  const bracket = bracketMaximum(likelihood, BOXCOX_BRACKET);
  return bracket ? refinePeak(boxcoxSlope(values), goldenMaximum(likelihood, bracket)) : NUM_ERROR;
}

/** scipy's bounds on Yeo-Johnson's lambda, wide as the floating range allows for the largest |x|. */
function yeojohnsonBounds(values: readonly number[]): [number, number] {
  const logLargest = Math.log1p(20 * Math.max(...values.map(Math.abs)));
  const [logEps, logTiny, logMax] = [Math.log(Number.EPSILON), Math.log(2 ** -1022), Math.log(Number.MAX_VALUE)];
  const [low, high] = [(logTiny - logEps) / 2 / logLargest, (logMax + logEps) / 2 / logLargest];
  if (values.every((value) => value < 0)) return [2 - high, 2 - low];
  return values.some((value) => value < 0) ? [Math.max(2 - high, low), Math.min(2 - low, high)] : [low, high];
}

/** Yeo-Johnson's maximum-likelihood lambda: 1 when every value is 0, as scipy; #DIV/0! for fewer than two values or other constant data; #NUM! where scipy's bounds cross. */
export function yeojohnsonLambda(values: readonly number[]): number | SpreadsheetError {
  if (values.every((value) => value === 0)) return 1;
  if (values.length < 2 || values.every((value) => value === values[0])) return DIV_ZERO_ERROR;
  const bounds = yeojohnsonBounds(values);
  // Values of both signs this large leave no lambda whose transform stays finite: scipy raises.
  if (bounds[0] > bounds[1]) return NUM_ERROR;
  const peak = goldenMaximum((lambda) => yeojohnsonLogLikelihood(values, lambda), bounds);
  return refinePeak(yeojohnsonSlope(values), peak);
}
