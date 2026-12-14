/**
 * META.ANALYSIS: not an Excel or Google Sheets function; statsmodels' combine_effects over effect sizes and
 * their variances (COHEN.D's, ODDSRATIO's, …). Effects and variances are read as AVERAGE.WEIGHTED reads a
 * value–weight pair; the rules live in meta-analysis-math.ts and meta-pooling-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import type { CellArray } from "../types";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { META_METHODS, metaAnalysis, pairingError, studiesOf } from "./meta-analysis-math";
import { weightedTable } from "./sheets-statistics";
import { cellGrid, isLeftOut } from "./table-args";
import { wordArg } from "./wordArg";

const EFFECTS_INDEX = 0;
const VARIANCES_INDEX = 1;
const METHOD_INDEX = 2;
const LABELS_INDEX = 3;

/** A table argument, a scalar that fails read as a one-cell table holding its error. */
function tableAt(args: string[], context: FunctionContext, index: number): CellArray {
  const read = weightedTable(args, context, index);
  return isSpreadsheetErrorValue(read) ? [[read.code]] : read;
}

/** (effects, variances, [method], [labels]): read in that order, the first error the answer. */
const metaAnalysisHandler: FunctionHandler = (args, context) => {
  const effects = tableAt(args, context, EFFECTS_INDEX);
  const variances = tableAt(args, context, VARIANCES_INDEX);
  const pairing = pairingError(effects, variances);
  if (pairing !== null) return pairing;
  const method = wordArg(args, context, METHOD_INDEX, META_METHODS, "dl");
  if (isSpreadsheetErrorValue(method)) return method;
  const labels = isLeftOut(args, LABELS_INDEX) ? null : cellGrid(args, context, LABELS_INDEX);
  const studies = studiesOf(effects, variances, labels);
  return isSpreadsheetErrorValue(studies) ? studies : metaAnalysis(studies, method);
};

functionRegistry.register({
  name: "META.ANALYSIS",
  handler: metaAnalysisHandler,
  minArgs: VARIANCES_INDEX + 1,
  maxArgs: LABELS_INDEX + 1,
  spills: true,
  description:
    'Pools effect sizes by inverse-variance weights, as statsmodels\' combine_effects: a row per study (study, effect, its 95% interval lower and upper, weight_fixed and weight_random as shares of 1), the fixed and the random pooled effects with their intervals, then Q, df, pval, I2 (%) and tau2; method "dl" (DerSimonian-Laird, the default) or "pm" (Paule-Mandel); a variance at or below 0 or more than 8192 distinct variances is #NUM!, fewer than two studies #DIV/0!; spills (not an Excel function)',
  examples: ["META.ANALYSIS(B2:B12, C2:C12)", 'META.ANALYSIS(B2:B12, C2:C12, "pm", A2:A12)'],
  category: "Statistical",
});
