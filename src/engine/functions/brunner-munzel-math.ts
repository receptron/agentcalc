/**
 * The Brunner-Munzel test that P(X < Y) + P(X = Y)/2 is one half, as scipy.stats.brunnermunzel with its
 * defaults (the t distribution): mid-ranks among both samples and within each give the statistic and
 * Welch-like degrees of freedom. A sample of fewer than two values, or no spread of the placements
 * (scipy's NaN), is #DIV/0!.
 */

import { DIV_ZERO_ERROR } from "../spreadsheet-errors";
import { studentCdf, studentUpperTail } from "./distribution-math";
import type { FisherAlternative } from "./fisher-exact-math";
import { midRanks } from "./hypothesis-tests-math";
import { sampleMean } from "./sampleMean";
import type { TestOutcome } from "./testResult";

const MIN_VALUES = 2;
const TWO_SIDES = 2;

/** A sample's placement variance: its pooled ranks less its own ranks, about their mean, over n − 1. */
function placementVariance(pooledRanks: readonly number[], ownRanks: readonly number[]): number {
  const differences = pooledRanks.map((rank, index) => rank - (ownRanks[index] ?? 0));
  const mean = sampleMean(differences);
  return differences.reduce((sum, difference) => sum + (difference - mean) ** 2, 0) / (differences.length - 1);
}

/** scipy's p value of −w under the alternative. */
function brunnerMunzelP(statistic: number, df: number, alternative: FisherAlternative): number {
  if (alternative === "less") return studentCdf(-statistic, df);
  if (alternative === "greater") return studentUpperTail(-statistic, df);
  return TWO_SIDES * studentUpperTail(Math.abs(statistic), df);
}

/** BRUNNERMUNZEL.TEST: w = nₓn_y(R̄_y − R̄ₓ) / ((nₓ + n_y)√(nₓSₓ² + n_yS_y²)) against t. */
export function brunnerMunzel(x: number[], y: number[], alternative: FisherAlternative): TestOutcome {
  const [nx, ny] = [x.length, y.length];
  if (nx < MIN_VALUES || ny < MIN_VALUES) return DIV_ZERO_ERROR;
  const pooled = midRanks([...x, ...y]).ranks;
  const [pooledX, pooledY] = [pooled.slice(0, nx), pooled.slice(nx)];
  const [sx, sy] = [placementVariance(pooledX, midRanks(x).ranks), placementVariance(pooledY, midRanks(y).ranks)];
  const spread = nx * sx + ny * sy;
  const statistic = (nx * ny * (sampleMean(pooledY) - sampleMean(pooledX))) / ((nx + ny) * Math.sqrt(spread));
  const df = spread ** 2 / ((nx * sx) ** 2 / (nx - 1) + (ny * sy) ** 2 / (ny - 1));
  return Number.isFinite(statistic) && df > 0 ? { statistic, pvalue: brunnerMunzelP(statistic, df, alternative) } : DIV_ZERO_ERROR;
}
