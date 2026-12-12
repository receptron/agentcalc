/**
 * D'Agostino's tests of normality, as scipy.stats' skewtest, kurtosistest and normaltest: the sample's
 * skewness and kurtosis (both biased, from the central moments) each turned into an approximately
 * normal z, and K² = z_skew² + z_kurt² against χ² with two degrees of freedom. scipy answers NaN below
 * eight values for the skewness (and so for K²) and below five for the kurtosis: #N/A here. A sample
 * that does not vary (scipy's m₂ ≤ (ε·mean)², NaN) is #DIV/0!.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { chiSquareUpper } from "./distribution-families-math";
import type { FisherAlternative } from "./fisher-exact-math";
import { zTail } from "./proportion-tests-math";
import { sampleMean } from "./sampleMean";
import type { TestOutcome } from "./testResult";

const SKEW_MIN_COUNT = 8;
const KURTOSIS_MIN_COUNT = 5;
const NORMAL_TEST_DF = 2;

interface Moments {
  n: number;
  m2: number;
  m3: number;
  m4: number;
}

const momentAbout = (values: readonly number[], mean: number, order: number): number => sampleMean(values.map((value) => (value - mean) ** order));

/** The second to fourth central moments, or #DIV/0! for no spread as scipy counts it. */
function momentsOf(values: readonly number[]): Moments | SpreadsheetError {
  const mean = sampleMean([...values]);
  const m2 = momentAbout(values, mean, 2);
  if (m2 <= (Number.EPSILON * mean) ** 2) return DIV_ZERO_ERROR;
  return { n: values.length, m2, m3: momentAbout(values, mean, 3), m4: momentAbout(values, mean, 4) };
}

/** skewtest's z from the biased skewness b, D'Agostino's transformation (a b of 0 counts as 1, as scipy). */
function skewZ({ n, m2, m3 }: Moments): number {
  const scaled = (m3 / m2 ** 1.5) * Math.sqrt(((n + 1) * (n + 3)) / (6 * (n - 2)));
  const beta2 = (3 * (n ** 2 + 27 * n - 70) * (n + 1) * (n + 3)) / ((n - 2) * (n + 5) * (n + 7) * (n + 9));
  const w2 = -1 + Math.sqrt(2 * (beta2 - 1));
  const delta = 1 / Math.sqrt(0.5 * Math.log(w2));
  const alpha = Math.sqrt(2 / (w2 - 1));
  const y = (scaled === 0 ? 1 : scaled) / alpha;
  return delta * Math.log(y + Math.sqrt(y ** 2 + 1));
}

/** Anscombe and Glynn's A for kurtosistest, from the third standardised moment of b₂'s distribution. */
function anscombeA(n: number): number {
  const root = ((6 * (n * n - 5 * n + 2)) / ((n + 7) * (n + 9))) * Math.sqrt((6 * (n + 3) * (n + 5)) / (n * (n - 2) * (n - 3)));
  return 6 + (8 / root) * (2 / root + Math.sqrt(1 + 4 / root ** 2));
}

/** kurtosistest's z from the biased kurtosis b₂ = m₄ / m₂² (NaN where scipy's denominator is 0). */
function kurtosisZ({ n, m2, m4 }: Moments): number {
  const expected = (3 * (n - 1)) / (n + 1);
  const variance = (24 * n * (n - 2) * (n - 3)) / ((n + 1) * (n + 1) * (n + 3) * (n + 5));
  const x = (m4 / m2 ** 2 - expected) / Math.sqrt(variance);
  const a = anscombeA(n);
  const denominator = 1 + x * Math.sqrt(2 / (a - 4));
  const term2 = denominator === 0 ? Number.NaN : Math.sign(denominator) * Math.cbrt((1 - 2 / a) / Math.abs(denominator));
  return (1 - 2 / (9 * a) - term2) / Math.sqrt(2 / (9 * a));
}

/** A z test of `values` with at least `minimum` of them; a z of NaN is #DIV/0!. */
function zTest(values: readonly number[], minimum: number, zOf: (moments: Moments) => number, alternative: FisherAlternative): TestOutcome {
  if (values.length < minimum) return NA_ERROR;
  const moments = momentsOf(values);
  if (isSpreadsheetErrorValue(moments)) return moments;
  const z = zOf(moments);
  return Number.isNaN(z) ? DIV_ZERO_ERROR : { statistic: z, pvalue: zTail(z, alternative) };
}

/** SKEW.TEST: scipy.stats.skewtest. */
export const skewTest = (values: readonly number[], alternative: FisherAlternative): TestOutcome => zTest(values, SKEW_MIN_COUNT, skewZ, alternative);

/** KURT.TEST: scipy.stats.kurtosistest. */
export const kurtosisTest = (values: readonly number[], alternative: FisherAlternative): TestOutcome =>
  zTest(values, KURTOSIS_MIN_COUNT, kurtosisZ, alternative);

/** NORMAL.TEST: scipy.stats.normaltest, K² = z_skew² + z_kurt² against χ²(2). */
export function normalTest(values: readonly number[]): TestOutcome {
  const [skew, kurtosis] = [skewTest(values, "two-sided"), kurtosisTest(values, "two-sided")];
  if (isSpreadsheetErrorValue(skew)) return skew;
  if (isSpreadsheetErrorValue(kurtosis)) return kurtosis;
  const k2 = skew.statistic ** 2 + kurtosis.statistic ** 2;
  return { statistic: k2, pvalue: chiSquareUpper(k2, NORMAL_TEST_DF) };
}
