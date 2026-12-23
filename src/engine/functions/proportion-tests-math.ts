/**
 * PROPORTIONS.ZTEST's and MCNEMAR.TEST's rules: statsmodels' proportions_ztest of two independent
 * proportions with the pooled variance, and statsmodels' mcnemar test of a paired 2×2 table.
 */

import { scaledOnce } from "./scaled-once-math";
import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { binomialCdf, chiSquareUpper } from "./distribution-families-math";
import { normalCdf, normalUpperTail } from "./distribution-math";
import type { FisherAlternative } from "./fisher-exact-math";

const HALF = 0.5;
const TWO_SIDES = 2;
// McNemar's statistic has one degree of freedom, and its continuity correction takes 1 off |b − c|.
const MCNEMAR_DOF = 1;
const CONTINUITY = 1;

/** The p value of z under the alternative: "less" P(Z ≤ z), "greater" P(Z ≥ z), else both tails. */
export const zTail = (z: number, alternative: FisherAlternative): number => {
  if (alternative === "less") return normalCdf(z);
  if (alternative === "greater") return normalUpperTail(z);
  return TWO_SIDES * normalUpperTail(Math.abs(z));
};

/** Two samples' successes and trials: a count below 0 or past its trials, trials below 0, or a
 *  total past the largest number, is #NUM!; no trials, or a pooled proportion of 0 or 1 (statsmodels' NaN), #DIV/0!. */
export function proportionsZTest(successes: readonly number[], trials: readonly number[], alternative: FisherAlternative): number | SpreadsheetError {
  const [x1 = 0, x2 = 0] = successes;
  const [n1 = 0, n2 = 0] = trials;
  if (!Number.isFinite(x1 + x2 + n1 + n2)) return NUM_ERROR;
  if (x1 < 0 || x2 < 0 || n1 < 0 || n2 < 0 || x1 > n1 || x2 > n2) return NUM_ERROR;
  if (n1 === 0 || n2 === 0) return DIV_ZERO_ERROR;
  const pooled = (x1 + x2) / (n1 + n2);
  const variance = pooled * (1 - pooled) * (1 / n1 + 1 / n2);
  if (!(variance > 0) || !Number.isFinite(variance)) return DIV_ZERO_ERROR;
  return zTail((x1 / n1 - x2 / n2) / Math.sqrt(variance), alternative);
}

export interface McNemarOptions {
  exact: boolean;
  correction: boolean;
}

/** McNemar's test on the discordant counts b (top right) and c (bottom left) of [[a, b], [c, d]].
 *  Exact: twice the binomial lower tail of the smaller at one half, at most 1. Otherwise the
 *  chi-square tail of (|b − c| − 1)² / (b + c), without the 1 when uncorrected; no discordant pairs
 *  there is #DIV/0!. Discordant counts past the largest number are #NUM!. */
export function mcnemar([, b = 0, c = 0]: readonly number[], { exact, correction }: McNemarOptions): number | SpreadsheetError {
  const discordant = b + c;
  if (!Number.isFinite(discordant)) return NUM_ERROR;
  if (exact)
    return Math.min(
      1,
      scaledOnce(TWO_SIDES, (scale) => binomialCdf(Math.min(b, c), discordant, HALF, scale)),
    );
  if (discordant === 0) return DIV_ZERO_ERROR;
  const statistic = (Math.abs(b - c) - (correction ? CONTINUITY : 0)) ** 2 / discordant;
  return chiSquareUpper(statistic, MCNEMAR_DOF);
}
