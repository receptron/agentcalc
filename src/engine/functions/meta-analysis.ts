/**
 * META.ANALYSIS: not an Excel or Google Sheets function; statsmodels' combine_effects over effect sizes and
 * their variances (COHEN.D's, ODDSRATIO's, …). Effects and variances are read as AVERAGE.WEIGHTED reads a
 * value–weight pair; the rules live in meta-analysis-math.ts and meta-pooling-math.ts.
 */

import { failureAsValue } from "../argumentFailure";
import { invalidRefError } from "../formulaError";
import { namesMissingSheet } from "../rangeArguments";
import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { META_METHODS, metaAnalysis, pairingError, studiesOf } from "./meta-analysis-math";
import { weightedTable } from "./sheets-statistics";
import { firstError } from "./sheets-statistics-math";
import { cellGridOrError, isLeftOut } from "./table-args";
import { wordArg } from "./wordArg";

const EFFECTS_INDEX = 0;
const VARIANCES_INDEX = 1;
const METHOD_INDEX = 2;
const LABELS_INDEX = 3;

/** (effects, variances, [method], [labels]): read in that order, the first error the answer: variances that
 *  fail to calculate answer after an error cell in effects. A sheet the workbook lacks, in any argument, is the
 *  whole formula's #REF!, as SUM's and CORREL's are, whatever an earlier argument holds. */
const metaAnalysisHandler: FunctionHandler = (args, context) => {
  const missingSheet = (arg: string): boolean => namesMissingSheet(arg, context.sheetNames);
  const missing = args.find(missingSheet);
  if (missing !== undefined) throw invalidRefError(missing);
  const effects = weightedTable(args, context, EFFECTS_INDEX);
  if (isSpreadsheetErrorValue(effects)) return effects;
  const variances = failureAsValue(() => weightedTable(args, context, VARIANCES_INDEX), missingSheet)(args[VARIANCES_INDEX] ?? "");
  if (isSpreadsheetErrorValue(variances)) return firstError(effects.flat()) ?? variances;
  const pairing = pairingError(effects, variances);
  if (pairing !== null) return pairing;
  const method = wordArg(args, context, METHOD_INDEX, META_METHODS, "dl");
  if (isSpreadsheetErrorValue(method)) return method;
  const labels = isLeftOut(args, LABELS_INDEX) ? null : cellGridOrError(args, context, LABELS_INDEX);
  if (isSpreadsheetErrorValue(labels)) return labels;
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
