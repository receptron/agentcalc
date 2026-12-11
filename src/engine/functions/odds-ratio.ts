/**
 * ODDSRATIO and RELATIVERISK: not Excel or Google Sheets functions; scipy.stats.contingency's
 * odds_ratio and relative_risk with their confidence intervals, each spilled as statistic, low and
 * high. ODDSRATIO reads its 2×2 table as FISHER.TEST reads it (countTables.ts); the rules live in
 * odds-ratio-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { countTable, isTwoByTwo } from "./countTables";
import { numberArgs } from "./distribution-args";
import { HYPERGEOMETRIC_COUNT_LIMIT } from "./distribution-domains";
import { FISHER_ALTERNATIVES } from "./fisher-exact-math";
import { ODDS_RATIO_KINDS, oddsRatio, relativeRisk, type Estimate, type OddsRatioKind } from "./odds-ratio-math";
import { optionalNumberArg, type Read } from "./table-args";
import { statisticCell } from "./testResult";
import { wordArg } from "./wordArg";

const DEFAULT_CONFIDENCE = 0.95;
// The conditional estimate sums every count the top-left cell could hold, a few hundred times over.
const MAX_CONDITIONAL_SUPPORT = 50_000;
const [EXPOSED_CASES, EXPOSED_TOTAL, CONTROL_CASES, CONTROL_TOTAL, RISK_CONFIDENCE] = [0, 1, 2, 3, 4];

/** statistic, low and high beside their labels; NaN #DIV/0!, an infinite end #NUM!. */
const estimateRows = ({ statistic, low, high }: Estimate): CellValue[][] => [
  ["statistic", statisticCell(statistic)],
  ["low", statisticCell(low)],
  ["high", statisticCell(high)],
];

/** A confidence level strictly between 0 and 1 (#NUM! otherwise), 0.95 when left out. */
function confidenceArg(args: string[], context: FunctionContext, at: number): Read<number> {
  const level = optionalNumberArg(args, context, at, DEFAULT_CONFIDENCE);
  if (isSpreadsheetErrorValue(level)) return level;
  return level > 0 && level < 1 ? level : NUM_ERROR;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The number of counts the top-left cell could hold with the table's margins. */
function supportSize([a = 0, b = 0, c = 0, d = 0]: readonly number[]): number {
  const [rowTotal, columnTotal] = [a + b, a + c];
  return Math.min(rowTotal, columnTotal) - Math.max(0, columnTotal - (c + d)) + 1;
}

/** A conditional estimate over a total HYPGEOM.DIST refuses (FISHER.TEST's bound, which keeps the margins
 *  exact integers) or over too many possible counts. */
const tooLarge = (counts: readonly number[], kind: OddsRatioKind): boolean =>
  kind === "conditional" && (sum(counts) >= HYPERGEOMETRIC_COUNT_LIMIT || supportSize(counts) > MAX_CONDITIONAL_SUPPORT);

// ODDSRATIO(table, [kind], [confidence_level], [alternative])
const oddsRatioHandler: FunctionHandler = (args, context) => {
  const table = countTable(args, context, 0, { whole: true, fits: isTwoByTwo });
  if (isSpreadsheetErrorValue(table)) return table;
  const kind = wordArg(args, context, 1, ODDS_RATIO_KINDS, "conditional");
  if (isSpreadsheetErrorValue(kind)) return kind;
  const confidence = confidenceArg(args, context, 2);
  if (isSpreadsheetErrorValue(confidence)) return confidence;
  const alternative = wordArg(args, context, 3, FISHER_ALTERNATIVES, "two-sided");
  if (isSpreadsheetErrorValue(alternative)) return alternative;
  const counts = table.flat();
  return tooLarge(counts, kind) ? NUM_ERROR : estimateRows(oddsRatio(counts, kind, { confidence, alternative }));
};

/** Whole counts: cases from 0 and totals from 1, cases no more than their total (#NUM! otherwise). */
const validRisk = ([exposedCases = 0, exposedTotal = 0, controlCases = 0, controlTotal = 0]: readonly number[]): boolean =>
  [exposedCases, exposedTotal, controlCases, controlTotal].every(Number.isInteger) &&
  exposedCases >= 0 &&
  controlCases >= 0 &&
  exposedCases <= exposedTotal &&
  controlCases <= controlTotal &&
  exposedTotal >= 1 &&
  controlTotal >= 1;

// RELATIVERISK(exposed_cases, exposed_total, control_cases, control_total, [confidence_level])
const relativeRiskHandler: FunctionHandler = (args, context) => {
  const counts = numberArgs(args, context, RISK_CONFIDENCE);
  if (isSpreadsheetErrorValue(counts)) return counts;
  const confidence = confidenceArg(args, context, RISK_CONFIDENCE);
  if (isSpreadsheetErrorValue(confidence)) return confidence;
  if (!validRisk(counts)) return NUM_ERROR;
  const at = (index: number): number => counts[index] ?? 0;
  const exposed = { cases: at(EXPOSED_CASES), total: at(EXPOSED_TOTAL) };
  return estimateRows(relativeRisk(exposed, { cases: at(CONTROL_CASES), total: at(CONTROL_TOTAL) }, confidence));
};

[
  {
    name: "ODDSRATIO",
    handler: oddsRatioHandler,
    minArgs: 1,
    maxArgs: 4,
    spills: true,
    description:
      'The odds ratio of a 2x2 table of counts with its confidence interval, as scipy.stats.contingency.odds_ratio: spills statistic, low and high; kind "conditional" (the default, the conditional maximum likelihood estimate with Fisher\'s exact limits) or "sample" (a·d/(b·c) with Woolf\'s log interval), confidence_level 0.95 unless given, alternative "two-sided" (the default), "less" or "greater" (not an Excel function)',
    examples: ["ODDSRATIO(B2:C3)", 'ODDSRATIO(B2:C3, "sample", 0.9)'],
  },
  {
    name: "RELATIVERISK",
    handler: relativeRiskHandler,
    minArgs: 4,
    maxArgs: 5,
    spills: true,
    description:
      "The relative risk (risk ratio) of the exposed group's cases over the control group's, with Katz's confidence interval, as scipy.stats.contingency.relative_risk: spills statistic, low and high; confidence_level 0.95 unless given (not an Excel function)",
    examples: ["RELATIVERISK(12, 17, 3, 12)", "RELATIVERISK(B2, B3, C2, C3, 0.9)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
