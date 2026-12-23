/**
 * Sample statistics worked exactly over the values as whole units of 2^−1074 (exactRational.ts) and rounded once, for
 * samples with a value past the scale where squaring and summing in doubles holds. Within that scale the callers keep
 * their plain arithmetic. Pure.
 */

import { nearestOf, nearestRootOf, ratio, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";
import type { ScaledNumber } from "./scaledNumber";

// Inside 2^±PLAIN_SCALE_BITS a value's square, any sample's sum of them and the ratios built from them stay normal doubles.
const PLAIN_SCALE_BITS = 400;
const SMALLEST_PLAIN = 2 ** -PLAIN_SCALE_BITS;
const LARGEST_PLAIN = 2 ** PLAIN_SCALE_BITS;
// A root of a quantity in units of 2^−1074 halves the power: √(q · 2^−1074) = √q · 2^−537.
const HALF_UNIT_EXPONENT = UNIT_EXPONENT / 2;

const holdsPlainScale = (value: number): boolean => value === 0 || (Math.abs(value) >= SMALLEST_PLAIN && Math.abs(value) <= LARGEST_PLAIN);

/** Whether no value is past the plain scale's top, so any past it is below its bottom. */
export const staysUnderPlainTop = (values: readonly number[]): boolean => values.every((value) => Math.abs(value) <= LARGEST_PLAIN);

/** Whether finite values have one past the plain scale, so a statistic over them is worked exactly. */
export const needsExactWork = (values: readonly number[]): boolean => values.every(Number.isFinite) && !values.every(holdsPlainScale);

/** The count, the sum and the sum of squares of the values, in units and units squared. */
export interface SampleSums {
  count: bigint;
  sum: bigint;
  squares: bigint;
}

export function sampleSums(values: readonly number[]): SampleSums {
  const units = values.map(unitsOf);
  const sum = units.reduce((total, unit) => total + unit, 0n);
  return { count: BigInt(values.length), sum, squares: units.reduce((total, unit) => total + unit * unit, 0n) };
}

/** n·Σ(u − ū)²: the centred squares times the count, in units squared, exactly. */
export const centredSquares = ({ count, sum, squares }: SampleSums): bigint => count * squares - sum * sum;

const signed = (negative: boolean, magnitude: number): number => (negative ? -magnitude : magnitude);

const bitLength = (value: bigint): number => (value === 0n ? 0 : value.toString(2).length);

/** √q in units of 2^−unitExponent as a mantissa near 1 and its power of two, the root rounded once at any scale. */
export function scaledRoot(q: Rational, unitExponent: number): ScaledNumber {
  if (q.numerator === 0n) return { mantissa: 0, exponent: 0 };
  const exponent = Math.floor((bitLength(q.numerator) - bitLength(q.denominator)) / 2) - unitExponent;
  return { mantissa: nearestRootOf(q, unitExponent + exponent), exponent };
}

/** The sample variance C / (n(n − 1)) in units squared, for two or more values. */
const sampleVarianceUnits = (sums: SampleSums): Rational => ratio(centredSquares(sums), sums.count * (sums.count - 1n));

/** The sample standard deviation of two or more finite values, rounded once and carried with its power of two apart. */
export const exactSampleStdev = (values: readonly number[]): ScaledNumber => scaledRoot(sampleVarianceUnits(sampleSums(values)), UNIT_EXPONENT);

/** √(s² · periods) for two or more values and periods above 0: (C · P) / (n(n − 1)) in units cubed, one root. */
export function exactVolatility(values: readonly number[], periodsPerYear: number): number {
  const variance = sampleVarianceUnits(sampleSums(values));
  return nearestRootOf(ratio(variance.numerator * unitsOf(periodsPerYear), variance.denominator), UNIT_EXPONENT + HALF_UNIT_EXPONENT);
}

/** mean / s · √periods for two or more values and periods above 0: its square is S²(n − 1)P / (nC); null without a spread. */
export function exactSharpe(values: readonly number[], periodsPerYear: number): number | null {
  const sums = sampleSums(values);
  if (centredSquares(sums) === 0n) return null;
  const square = ratio(sums.sum * sums.sum * (sums.count - 1n) * unitsOf(periodsPerYear), sums.count * centredSquares(sums));
  return signed(sums.sum < 0n, nearestRootOf(square, HALF_UNIT_EXPONENT));
}

/** s / √n for two or more values: C / (n²(n − 1)) in units squared, one root. */
export function exactStandardError(values: readonly number[]): number {
  const sums = sampleSums(values);
  return nearestRootOf(ratio(centredSquares(sums), sums.count * sums.count * (sums.count - 1n)), UNIT_EXPONENT);
}

/** The population standard deviation over the mean: its square is C / S², without units; null for a mean of 0. */
export function exactVariation(values: readonly number[]): number | null {
  const sums = sampleSums(values);
  if (sums.sum === 0n) return null;
  return signed(sums.sum < 0n, nearestRootOf(ratio(centredSquares(sums), sums.sum * sums.sum), 0));
}

/** Σ(r − r̄)(b − b̄) / Σ(b − b̄)² for series of one length, two or more: (nΣrb − ΣrΣb) / C_b; null without a benchmark spread. */
export function exactBeta(returns: readonly number[], benchmark: readonly number[]): number | null {
  const [r, b] = [sampleSums(returns), sampleSums(benchmark)];
  if (centredSquares(b) === 0n) return null;
  const cross = returns.reduce((total, value, k) => total + unitsOf(value) * unitsOf(benchmark[k] ?? 0), 0n);
  return nearestOf(ratio(r.count * cross - r.sum * b.sum, centredSquares(b)), 0);
}

/** (d·nx·ny)² over (x̄ − ȳ) contrast c = Sx·ny − Sy·nx: c²(N − 2) / (nx·ny·(Cx·ny + Cy·nx)) for the pooled spread. */
const pooledSquare = (x: SampleSums, y: SampleSums, contrast: bigint): Rational =>
  ratio(contrast * contrast * (x.count + y.count - 2n), x.count * y.count * (centredSquares(x) * y.count + centredSquares(y) * x.count));

/** The same over the root of the two sample variances' average: 2c²(nx − 1)(ny − 1) / (nx·ny·(Cx·ny(ny − 1) + Cy·nx(nx − 1))). */
function averagedSquare(x: SampleSums, y: SampleSums, contrast: bigint): Rational {
  const spread = centredSquares(x) * y.count * (y.count - 1n) + centredSquares(y) * x.count * (x.count - 1n);
  return ratio(2n * contrast * contrast * (x.count - 1n) * (y.count - 1n), x.count * y.count * spread);
}

/** Cohen's d of two groups of two or more values each, times `correction`, rounded once; null where neither has a spread. */
export function exactEffectSize(first: readonly number[], second: readonly number[], paired: boolean, correction: Rational): number | null {
  const [x, y] = [sampleSums(first), sampleSums(second)];
  if (centredSquares(x) === 0n && centredSquares(y) === 0n) return null;
  const contrast = x.sum * y.count - y.sum * x.count;
  const square = (paired ? averagedSquare : pooledSquare)(x, y, contrast);
  const scale = correction.numerator * correction.numerator;
  const corrected = ratio(square.numerator * scale, square.denominator * correction.denominator * correction.denominator);
  return signed(contrast < 0n !== correction.numerator < 0n, nearestRootOf(corrected, 0));
}
