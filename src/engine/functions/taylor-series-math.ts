/**
 * Arithmetic on truncated Taylor series: coefficient k of a series is f⁽ᵏ⁾(x0)/k!, all series of one length.
 * The recurrences are the standard ones of Taylor-mode automatic differentiation (Griewank & Walther,
 * "Evaluating Derivatives", ch. 13), each exact to rounding. null marks a point where the function is not
 * analytic or not defined (a division by a series starting at 0, LN of a non-positive start, a fractional
 * power of 0), which the caller answers as #NUM!. Pure.
 */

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

/** a^r for a constant r with a_0 ≠ 0: p_k = (1/(k a_0)) Σ_{j=1}^{k} ((r+1) j − k) a_j p_{k−j}. */
function powerFromNonzero(a: Series, r: number): Series | null {
  const a0 = at(a, 0);
  const p0 = a0 ** r;
  if (!Number.isFinite(p0)) return null;
  return recurrence(a.length, (p, k) => (k === 0 ? p0 : sum(1, k, (j) => ((r + 1) * j - k) * at(a, j) * at(p, k - j)) / (k * a0)));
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

/** sech²(x) without forming 1 − tanh²(x), which cancels to 0 once tanh rounds to ±1. */
const sechSquared = (x: number): number => {
  const decay = Math.exp(-2 * Math.abs(x));
  return (4 * decay) / (1 + decay) ** 2;
};

const logSechSquared = (x: number): number => Math.log(4) - 2 * Math.abs(x) - 2 * Math.log1p(Math.exp(-2 * Math.abs(x)));

const SMALLEST_NORMAL = 2 ** -1022;

/**
 * tanh's series once sech²(a₀) is below double range: t_k = sech²(a₀)·τ_k, where τ runs the recurrence with
 * u₀ = 1 and without the products of two t_k (sech⁴, below range too), in signed logs so no term leaves range.
 */
function saturatedTanhSeries(a: Series): Series {
  const sign = Math.sign(at(a, 0));
  const tau = indices(a.length).reduce<SignedLog[]>((sofar, k) => {
    const u = (m: number): SignedLog => (m === 0 ? toSignedLog(1) : signedLogTimes(toSignedLog(-2 * sign), sofar[m] ?? ZERO_LOG));
    const terms = indices(k).map((i) => signedLogTimes(toSignedLog(at(a, i + 1) * ((i + 1) / k)), u(k - i - 1)));
    return [...sofar, k === 0 ? ZERO_LOG : signedLogSum(terms)];
  }, []);
  const slope: SignedLog = { sign: 1, log: logSechSquared(at(a, 0)) };
  return tau.map((value, k) => (k === 0 ? sign : fromSignedLog(signedLogTimes(slope, value))));
}

/** tanh(a) by t′ = u·a′ with u = 1 − t²: t_k = Σ (j/k) a_j u_{k−j}; finite wherever tanh is, unlike sinh/cosh. */
export function tanhSeries(a: Series): Series {
  const startSlope = sechSquared(at(a, 0));
  if (startSlope < SMALLEST_NORMAL) return saturatedTanhSeries(a);
  return indices(a.length).reduce<number[]>((tanh, k) => {
    if (k === 0) return [Math.tanh(at(a, 0))];
    const u = (m: number): number => (m === 0 ? startSlope : -sum(0, m, (i) => at(tanh, i) * at(tanh, m - i)));
    return [...tanh, sum(1, k, (j) => at(a, j) * (j / k) * u(k - j))];
  }, []);
}

/** The series whose derivative is `derivative` and whose value at x0 is `start`: c_k = d_{k−1}/k. */
export const integratedSeries = (start: number, derivative: Series): Series => derivative.map((_, k) => (k === 0 ? start : at(derivative, k - 1) / k));

/** a′ as a series: d_k = (k+1) a_{k+1}, the last coefficient 0. */
export const derivedSeries = (a: Series): Series => a.map((_, k) => (k + 1) * at(a, k + 1));
