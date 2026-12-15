/**
 * Arithmetic on truncated Taylor series: coefficient k of a series is f⁽ᵏ⁾(x0)/k!, all series of one length.
 * The recurrences are the standard ones of Taylor-mode automatic differentiation (Griewank & Walther,
 * "Evaluating Derivatives", ch. 13), each exact to rounding. null marks a point where the function is not
 * analytic or not defined (a division by a series starting at 0, LN of a non-positive start, a fractional
 * power of 0), which the caller answers as #NUM!. Pure.
 */

import { productPieces, scaledOf, scaledSum } from "./exact-residual-math";
import { plainValue, type ScaledNumber } from "./scaledNumber";
import { fromSignedLog, signedLogSum, signedLogTimes, toSignedLog, ZERO_LOG, type SignedLog } from "./signed-log-math";

export type Series = readonly number[];

const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);

export const constantSeries = (value: number, length: number): Series => indices(length).map((k) => (k === 0 ? value : 0));

export const variableSeries = (x0: number, length: number): Series => indices(length).map((k) => (k === 0 ? x0 : k === 1 ? 1 : 0));

export const isConstantSeries = (series: Series): boolean => series.every((coefficient, k) => k === 0 || coefficient === 0);

const at = (series: Series, k: number): number => series[k] ?? 0;

export const addSeries = (a: Series, b: Series): Series => a.map((value, k) => value + at(b, k));
export const subtractSeries = (a: Series, b: Series): Series => a.map((value, k) => value - at(b, k));
export const negateSeries = (a: Series): Series => a.map((value) => -value);
export const scaleSeries = (a: Series, factor: number): Series => a.map((value) => value * factor);

/** Σ_{j=from}^{to} term(j). */
const sum = (from: number, to: number, term: (j: number) => number): number =>
  indices(Math.max(0, to - from + 1)).reduce((total, i) => total + term(from + i), 0);

/** The Cauchy product. */
export const multiplySeries = (a: Series, b: Series): Series => a.map((_, k) => sum(0, k, (j) => at(a, j) * at(b, k - j)));

/** Coefficients built one by one, each from the ones before it. */
function recurrence(length: number, next: (built: number[], k: number) => number): Series {
  return indices(length).reduce<number[]>((built, k) => {
    built.push(next(built, k));
    return built;
  }, []);
}

/** a/b: q_k = (a_k − Σ_{j≥1} b_j q_{k−j}) / b_0. */
export function divideSeries(a: Series, b: Series): Series | null {
  const b0 = at(b, 0);
  if (b0 === 0) return null;
  return recurrence(a.length, (q, k) => (at(a, k) - sum(1, k, (j) => at(b, j) * at(q, k - j))) / b0);
}

/** exp(a): e_k = (1/k) Σ_{j=1}^{k} j a_j e_{k−j}. */
export const expSeries = (a: Series): Series =>
  recurrence(a.length, (e, k) => (k === 0 ? Math.exp(at(a, 0)) : sum(1, k, (j) => j * at(a, j) * at(e, k - j)) / k));

/** ln(a) for a_0 > 0: l_k = (a_k − (1/k) Σ_{j=1}^{k−1} j l_j a_{k−j}) / a_0. */
export function lnSeries(a: Series): Series | null {
  const a0 = at(a, 0);
  if (!(a0 > 0)) return null;
  return recurrence(a.length, (l, k) => (k === 0 ? Math.log(a0) : (at(a, k) - sum(1, k - 1, (j) => j * at(l, j) * at(a, k - j)) / k) / a0));
}

// Below this a^r's start has left the normal numbers, and the scaled route is not taken (the plain answer stands).
const SMALLEST_NORMAL = 2.2250738585072014e-308;
// The scaled route answers only a coefficient whose error bound, relative to it, is below this; past it cancellation
// has consumed the digits the earlier, rounded coefficients carried, and the answer is #NUM! as the plain route's.
const SCALED_ERROR_LIMIT = 2 ** -40;
const ROUNDING = Number.EPSILON;

/** A coefficient of a^r: its plain value, the same value scaled apart from its exponent, whether the plain value is the
 *  coefficient itself (false once the scaled route has been taken), and a bound on its relative error. */
interface PowerTerm {
  readonly value: number;
  readonly scaled: ScaledNumber;
  readonly exact: boolean;
  readonly error: number;
}

const plainTerm = (value: number, error: number): PowerTerm => ({
  value,
  scaled: Number.isFinite(value) ? scaledOf(value) : { mantissa: value, exponent: 0 },
  exact: true,
  error,
});
const scaledTerm = (scaled: ScaledNumber, error: number): PowerTerm => ({ value: plainValue(scaled), scaled, exact: false, error });
const UNKNOWN_TERM: PowerTerm = { value: Number.NaN, scaled: { mantissa: Number.NaN, exponent: 0 }, exact: false, error: Number.POSITIVE_INFINITY };

/** A weight and a bound on its relative error. */
type Weight = readonly [ScaledNumber, number];

/** a^r for a constant r with a_0 ≠ 0: p_k = (1/(k a_0)) Σ_{j=1}^{k} ((r+1) j − k) a_j p_{k−j}. */
function powerFromNonzero(a: Series, r: number): Series | null {
  const p0 = at(a, 0) ** r;
  if (!Number.isFinite(p0)) return null;
  const first = plainTerm(p0, 2 * ROUNDING);
  const terms = indices(a.length - 1).reduce<PowerTerm[]>((built, i) => [...built, powerCoefficient(a, built, i + 1, r)], [first]);
  return terms.map((term) => term.value);
}

/** p_k by the plain formula, which keeps its rounding, except where that formula overflows (k·a_0 or a_j·p_{k−j} for a
 *  start near the largest number) and the scaled route is sound; anywhere else the plain answer, #NUM! included, stands. */
function powerCoefficient(a: Series, built: readonly PowerTerm[], k: number, r: number): PowerTerm {
  const exactSoFar = built.every((term) => term.exact);
  const plain = sum(1, k, (j) => ((r + 1) * j - k) * at(a, j) * (built[k - j]?.value ?? 0));
  const denominator = k * at(a, 0);
  const plainAnswer = (): PowerTerm => plainTerm(plain / denominator, coefficientError(a, built, k, plainWeight(r, k), finiteScaled(plain)));
  if (exactSoFar && Number.isFinite(plain) && Number.isFinite(denominator)) return plainAnswer();
  if (!scalable(a, built, k)) return exactSoFar ? plainAnswer() : UNKNOWN_TERM;
  const scaled = scaledPowerCoefficient(a, built, k, r);
  return scaled.error <= SCALED_ERROR_LIMIT ? scaled : UNKNOWN_TERM;
}

const finiteScaled = (value: number): ScaledNumber => (Number.isFinite(value) ? scaledOf(value) : { mantissa: Number.NaN, exponent: 0 });

/** The plain weight (r+1)·j − k, whose error is that of r+1 times j over what is left after subtracting k. */
const plainWeight =
  (r: number, k: number) =>
  (j: number): Weight => {
    const weight = (r + 1) * j - k;
    return [finiteScaled(weight), weight === 0 ? 0 : (ROUNDING * (Math.abs(r + 1) * j + k)) / Math.abs(weight)];
  };

/** The scaled route is taken only from a start whose power is a normal number, over finite series terms and finite
 *  earlier coefficients. */
const scalable = (a: Series, built: readonly PowerTerm[], k: number): boolean =>
  Math.abs(built[0]?.value ?? 0) >= SMALLEST_NORMAL &&
  indices(k + 1).every((j) => Number.isFinite(at(a, j))) &&
  built.every((term) => Number.isFinite(term.scaled.mantissa));

/** p_k = Σ_{j=1}^{k} (r·j + j − k) · a_j · p_{k−j} / (k·a_0), every product exact and the sum rounded once, so a
 *  weight or a sum that is exactly 0 stays 0. a^1 is a itself, which the separate roundings would not reproduce. */
function scaledPowerCoefficient(a: Series, built: readonly PowerTerm[], k: number, r: number): PowerTerm {
  if (r === 1) return scaledTerm(scaledOf(at(a, k)), 0);
  const weightOf = (j: number): Weight => [powerWeight(r, j, k), ROUNDING];
  const pieces = indices(k).flatMap((i) => {
    const j = i + 1;
    const weighted = productPieces(weightOf(j)[0], scaledOf(at(a, j)));
    return weighted.flatMap(([value, power]) => productPieces(scaledOf(value, power), built[k - j]?.scaled ?? scaledOf(0)));
  });
  const numerator = scaledSum(pieces);
  const start = scaledOf(at(a, 0));
  const denominator = scaledOf(k * start.mantissa, start.exponent);
  const value = scaledOf(numerator.mantissa / denominator.mantissa, numerator.exponent - denominator.exponent);
  return scaledTerm(value, coefficientError(a, built, k, weightOf, numerator));
}

/** r·j + (j − k) rounded once: never (r+1)·j − k, which overflows for a large r and loses a small one. */
const powerWeight = (r: number, j: number, k: number): ScaledNumber => scaledSum([...productPieces(scaledOf(r), scaledOf(j)), [j - k, 0]]);

/** A bound on p_k's relative error: each term's size times the errors it carries (its weight's, its earlier
 *  coefficient's, its own roundings), over the size of their sum. Cancellation in the sum is what makes it large. */
function coefficientError(a: Series, built: readonly PowerTerm[], k: number, weightOf: (j: number) => Weight, total: ScaledNumber): number {
  const spreads = indices(k).map((i) => termSpread(weightOf(i + 1), scaledOf(at(a, i + 1)), built[k - i - 1] ?? UNKNOWN_TERM));
  if (spreads.some(([value]) => !Number.isFinite(value)) || !Number.isFinite(total.mantissa)) return Number.POSITIVE_INFINITY;
  const spread = scaledSum(spreads);
  if (spread.mantissa === 0) return 2 * ROUNDING;
  if (total.mantissa === 0) return Number.POSITIVE_INFINITY;
  return plainValue({ mantissa: spread.mantissa / Math.abs(total.mantissa), exponent: spread.exponent - total.exponent }) + 2 * ROUNDING;
}

/** |w·a_j·p_{k−j}| times the relative errors it carries, as a piece; 0 for a term that is 0. */
function termSpread([weight, weightError]: Weight, term: ScaledNumber, earlier: PowerTerm): [number, number] {
  const size = Math.abs(weight.mantissa * term.mantissa * earlier.scaled.mantissa);
  if (size === 0) return [0, 0];
  return [size * (weightError + earlier.error + 3 * ROUNDING), weight.exponent + term.exponent + earlier.scaled.exponent];
}

/** a^n for a whole n ≥ 0 by repeated squaring, which needs no a_0 ≠ 0. */
function wholePower(a: Series, n: number): Series {
  if (n === 0) return constantSeries(1, a.length);
  const half = wholePower(a, Math.floor(n / 2));
  const squared = multiplySeries(half, half);
  return n % 2 === 0 ? squared : multiplySeries(squared, a);
}

/**
 * a^r for a constant exponent; null where Excel's ^ fails (a negative base to a fractional power) or a^r may not
 * be analytic: a base starting at 0 under any exponent but a whole positive one (0^0 is #NUM! in Excel, and a
 * truncated a cannot tell 0 from x^(2m)).
 */
export function powerSeries(a: Series, r: number): Series | null {
  if (at(a, 0) !== 0) return powerFromNonzero(a, r);
  return Number.isInteger(r) && r > 0 ? wholePower(a, r) : null;
}

/** sin(a) and cos(a) together: s_k = (1/k) Σ j a_j c_{k−j}, c_k = −(1/k) Σ j a_j s_{k−j}. */
export function sineCosine(a: Series, hyperbolic: boolean): { sine: Series; cosine: Series } {
  const sign = hyperbolic ? 1 : -1;
  const first = hyperbolic ? [Math.sinh(at(a, 0)), Math.cosh(at(a, 0))] : [Math.sin(at(a, 0)), Math.cos(at(a, 0))];
  const pairs = indices(a.length).reduce<{ sine: number[]; cosine: number[] }>(
    ({ sine, cosine }, k) => {
      if (k === 0) return { sine: [first[0] ?? 0], cosine: [first[1] ?? 0] };
      const s = sum(1, k, (j) => j * at(a, j) * at(cosine, k - j)) / k;
      const c = (sign * sum(1, k, (j) => j * at(a, j) * at(sine, k - j))) / k;
      return { sine: [...sine, s], cosine: [...cosine, c] };
    },
    { sine: [], cosine: [] },
  );
  return pairs;
}

/** ln sech²(x), formed without 1 − tanh²(x), which cancels to 0 once tanh rounds to ±1. */
const logSechSquared = (x: number): number => Math.log(4) - 2 * Math.abs(x) - 2 * Math.log1p(Math.exp(-2 * Math.abs(x)));

const negated = (value: SignedLog): SignedLog => ({ sign: -value.sign, log: value.log });

/**
 * tanh(a) by t′ = u·a′ with u = 1 − t², u₀ = sech²(a₀): t_k = Σ (j/k) a_j u_{k−j}, u_m = −Σ t_i t_{m−i}. Run in signed
 * logs, so a coefficient is non-finite only when it is itself past double range, as tanh's value never is.
 */
export function tanhSeries(a: Series): Series {
  const logSlope = logSechSquared(at(a, 0));
  const slope: SignedLog = logSlope === Number.NEGATIVE_INFINITY ? ZERO_LOG : { sign: 1, log: logSlope };
  const tanh = indices(a.length).reduce<SignedLog[]>((sofar, k) => {
    if (k === 0) return [toSignedLog(Math.tanh(at(a, 0)))];
    const term = (m: number): SignedLog => sofar[m] ?? ZERO_LOG;
    const u = (m: number): SignedLog => (m === 0 ? slope : negated(signedLogSum(indices(m + 1).map((i) => signedLogTimes(term(i), term(m - i))))));
    return [...sofar, signedLogSum(indices(k).map((i) => signedLogTimes(signedLogTimes(toSignedLog(at(a, i + 1)), toSignedLog((i + 1) / k)), u(k - i - 1))))];
  }, []);
  return tanh.map(fromSignedLog);
}

/** The series whose derivative is `derivative` and whose value at x0 is `start`: c_k = d_{k−1}/k. */
export const integratedSeries = (start: number, derivative: Series): Series => derivative.map((_, k) => (k === 0 ? start : at(derivative, k - 1) / k));

/** a′ as a series: d_k = (k+1) a_{k+1}, the last coefficient 0. */
export const derivedSeries = (a: Series): Series => a.map((_, k) => (k + 1) * at(a, k + 1));
