/**
 * The log-rank test, as statsmodels' survdiff: at each time where more than one subject is at risk,
 * each group's observed events against those expected from its share of the subjects at risk; over
 * the groups but the first, chisq = (O - E)' V⁻¹ (O - E) with one degree of freedom fewer than groups.
 * A group never at risk at such a time is left out of the test, as if it were not there.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { chiSquareUpper } from "./distribution-families-math";
import { dot } from "./linear-algebra-math";
import { decompose, solve, type Matrix } from "./matrix-math";
import { riskSteps, sum, type GroupedSubject, type RiskStep } from "./survival-math";

export interface LogRank {
  chisq: number;
  pvalue: number;
}

/** One step's observed minus expected events for each group but the first. */
function stepDifference({ atRisk, events }: RiskStep): number[] {
  const [total, deaths] = [sum(atRisk), sum(events)];
  return events.slice(1).map((observed, at) => observed - ((atRisk[at + 1] ?? 0) / total) * deaths);
}

/** One step's covariance of those differences: r_h (δ_gh - r_g) d (N - d) / (N - 1). */
function stepCovariance({ atRisk, events }: RiskStep): Matrix {
  const [total, deaths] = [sum(atRisk), sum(events)];
  const shares = atRisk.slice(1).map((count) => count / total);
  const scale = (deaths * (total - deaths)) / (total - 1);
  return shares.map((rowShare, g) => shares.map((share, h) => share * ((g === h ? 1 : 0) - rowShare) * scale));
}

const added = (left: Matrix, right: Matrix): Matrix => left.map((row, g) => row.map((value, h) => value + (right[g]?.[h] ?? 0)));

/** The steps with only the groups at risk somewhere among them: a group never at risk where the test
 *  counts carries nothing, and statsmodels' matrix would be singular with it. */
function informativeSteps(steps: readonly RiskStep[], groupCount: number): RiskStep[] {
  const kept = Array.from({ length: groupCount }, (_group, at) => at).filter((group) => steps.some(({ atRisk }) => (atRisk[group] ?? 0) > 0));
  const pick = (values: readonly number[]): number[] => kept.map((group) => values[group] ?? 0);
  return steps.map((step) => ({ ...step, atRisk: pick(step.atRisk), events: pick(step.events) }));
}

const zeroMatrix = (size: number): Matrix => Array.from({ length: size }, () => Array.from({ length: size }, () => 0));

/** The log-rank test over the groups at risk at some time where more than one subject is: #DIV/0! for
 *  fewer than two such groups, or a covariance with no inverse. */
export function logRank(subjects: readonly GroupedSubject[], groupCount: number): LogRank | SpreadsheetError {
  const steps = informativeSteps(
    riskSteps(subjects, groupCount).filter(({ atRisk }) => sum(atRisk) > 1),
    groupCount,
  );
  const degrees = (steps[0]?.atRisk.length ?? 0) - 1;
  if (degrees < 1) return DIV_ZERO_ERROR;
  const difference = steps.map(stepDifference).reduce((total, step) => total.map((value, at) => value + (step[at] ?? 0)), zeroMatrix(degrees)[0] ?? []);
  const decomposition = decompose(steps.map(stepCovariance).reduce(added, zeroMatrix(degrees)));
  if (decomposition === null) return DIV_ZERO_ERROR;
  const chisq = dot(difference, solve(decomposition, difference));
  return { chisq, pvalue: chiSquareUpper(Math.max(0, chisq), degrees) };
}
