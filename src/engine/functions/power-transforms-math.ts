/**
 * The rules of WINSORIZE, BOXCOX and YEOJOHNSON, as scipy's `mstats.winsorize(a, limits)`,
 * `boxcox(x, lmbda)` and `yeojohnson(x, lmbda)` compute them, lambda by maximum likelihood when it is
 * given; the maximum-likelihood lambda is in power-lambda-math.ts.
 */

/** scipy's special.boxcox treats a lambda this close to 0 as 0, the log. */
const BOXCOX_ZERO = 1e-19;
const EPSILON = Number.EPSILON;

/** scipy's mstats.winsorize: the floor(lower·n) smallest values set to the next one kept, then the floor(upper·n) largest to the largest kept. */
export function winsorize(values: readonly number[], lower: number, upper: number): number[] {
  const order = values.map((_, index) => index).toSorted((a, b) => (values[a] ?? 0) - (values[b] ?? 0));
  const result = [...values];
  const count = values.length;
  const lowCut = Math.trunc(lower * count);
  const lowValue = result[order[lowCut] ?? 0] ?? 0;
  if (lower > 0) order.slice(0, lowCut).forEach((index) => (result[index] = lowValue));
  const highKept = count - Math.trunc(count * upper);
  const highValue = result[order.at(highKept - 1) ?? 0] ?? 0;
  if (upper > 0) order.slice(highKept).forEach((index) => (result[index] = highValue));
  return result;
}

/** scipy's special.boxcox: log x at lambda 0, else (x^λ − 1)/λ as expm1(λ·log x)/λ. */
export const boxcox = (x: number, lambda: number): number => (Math.abs(lambda) < BOXCOX_ZERO ? Math.log(x) : Math.expm1(lambda * Math.log(x)) / lambda);

/** scipy's Yeo-Johnson transform of one value. */
export function yeojohnson(x: number, lambda: number): number {
  if (x >= 0) return Math.abs(lambda) < EPSILON ? Math.log1p(x) : Math.expm1(lambda * Math.log1p(x)) / lambda;
  return Math.abs(lambda - 2) > EPSILON ? -Math.expm1((2 - lambda) * Math.log1p(-x)) / (2 - lambda) : -Math.log1p(-x);
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The log of the population variance of the values. */
function logVariance(values: readonly number[]): number {
  const mean = sum(values) / values.length;
  return Math.log(sum(values.map((value) => (value - mean) ** 2)) / values.length);
}

/**
 * log var(e^u), through var(e^{u − m}) = var(expm1(u − m)) with m the largest u: no overflow, and
 * expm1 keeps the digits of values close together (λ near 0) as well as of values far apart.
 */
function logVarianceOfExp(exponents: readonly number[]): number {
  const largest = Math.max(...exponents);
  return 2 * largest + logVariance(exponents.map((exponent) => Math.expm1(exponent - largest)));
}

/** log var((e^{λ·u} − 1)/λ), the variance of a power transform of e^u, as scipy's _log_var takes it through logs. */
const logPowerVariance = (logs: readonly number[], lambda: number): number =>
  lambda === 0 ? logVariance(logs) : logVarianceOfExp(logs.map((log) => lambda * log)) - 2 * Math.log(Math.abs(lambda));

/** scipy's boxcox_llf: (λ − 1)·Σ log x − n/2 · log var(boxcox(x, λ)). */
export function boxcoxLogLikelihood(values: readonly number[], lambda: number): number {
  const logs = values.map(Math.log);
  return (lambda - 1) * sum(logs) - (values.length / 2) * logPowerVariance(logs, Math.abs(lambda) < BOXCOX_ZERO ? 0 : lambda);
}

/** log var of the Yeo-Johnson transform: through logs when every value has one sign, as scipy, else directly. */
function yeojohnsonLogVariance(values: readonly number[], lambda: number): number {
  if (values.every((value) => value >= 0)) return logPowerVariance(values.map(Math.log1p), Math.abs(lambda) < EPSILON ? 0 : lambda);
  if (values.every((value) => value < 0))
    return logPowerVariance(
      values.map((value) => Math.log1p(-value)),
      Math.abs(lambda - 2) < EPSILON ? 0 : 2 - lambda,
    );
  const variance = Math.exp(logVariance(values.map((value) => yeojohnson(value, lambda))));
  return variance >= Number.MIN_VALUE * 2 ** 52 ? Math.log(variance) : Number.NEGATIVE_INFINITY;
}

/** scipy's yeojohnson_llf: −n/2 · log var(y) + (λ − 1)·Σ sign(x)·log1p(|x|). */
export function yeojohnsonLogLikelihood(values: readonly number[], lambda: number): number {
  const signedLogs = sum(values.map((value) => Math.sign(value) * Math.log1p(Math.abs(value))));
  return (-values.length / 2) * yeojohnsonLogVariance(values, lambda) + (lambda - 1) * signedLogs;
}
