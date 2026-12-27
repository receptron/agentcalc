/**
 * META.ANALYSIS: not an Excel or Google Sheets function; statsmodels' combine_effects over effect sizes and
 * their variances (COHEN.D's, ODDSRATIO's, …). Effects and variances are read as AVERAGE.WEIGHTED reads a
 * value–weight pair; the rules live in meta-analysis-math.ts and meta-pooling-math.ts.
 */

import { failureAsValue } from "../argumentFailure";
import { invalidRefError } from "../formulaError";
import { namesMissingSheet } from "../rangeArguments";
import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isRangeNumber } from "../numericCoercion";
import { cellAt } from "../sparseCells";
import type { CellValue } from "../types";
import { blockKeptCells, isSparse, type CellBlock } from "./cellBlock";
import { META_METHODS, metaAnalysis, pairingError, studiesOf, type Study } from "./meta-analysis-math";
import { oversizedCells, storedOf } from "./pairSides";
import { sideLine, storedShapesAgree, weightedTable } from "./sheets-statistics";
import { firstError } from "./sheets-statistics-math";
import { cellGridOrError, isLeftOut, type Read } from "./table-args";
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
  const stored = (at: number): CellBlock | null => oversizedCells(args[at] ?? "", context);
  const effects = stored(EFFECTS_INDEX) ?? weightedTable(args, context, EFFECTS_INDEX);
  if (isSpreadsheetErrorValue(effects)) return effects;
  const variances = stored(VARIANCES_INDEX) ?? failureAsValue(() => weightedTable(args, context, VARIANCES_INDEX), missingSheet)(args[VARIANCES_INDEX] ?? "");
  if (isSpreadsheetErrorValue(variances)) return firstError(blockKeptCells(effects)) ?? variances;
  const pairing = isSparse(effects) || isSparse(variances) ? storedPairingError(effects, variances) : pairingError(effects, variances);
  if (pairing !== null) return pairing;
  const method = wordArg(args, context, METHOD_INDEX, META_METHODS, "dl");
  if (isSpreadsheetErrorValue(method)) return method;
  const labels = isLeftOut(args, LABELS_INDEX) ? null : (stored(LABELS_INDEX) ?? cellGridOrError(args, context, LABELS_INDEX));
  if (isSpreadsheetErrorValue(labels)) return labels;
  const studies = studiesOfBlocks(effects, variances, labels);
  return isSpreadsheetErrorValue(studies) ? studies : metaAnalysis(studies, method);
};

/** `pairingError` where a table is stored. */
const storedPairingError = (effects: CellBlock, variances: CellBlock): SpreadsheetError | null =>
  storedShapesAgree(effects, variances) ? firstError([...blockKeptCells(effects), ...blockKeptCells(variances)]) : VALUE_ERROR;

/** `studiesOf`, or where a table is stored `storedStudiesOf`. */
function studiesOfBlocks(effects: CellBlock, variances: CellBlock, labels: CellBlock | null): Read<Study[]> {
  if (!isSparse(effects) && !isSparse(variances) && (labels === null || !isSparse(labels))) return studiesOf(effects, variances, labels);
  return storedStudiesOf(effects, variances, labels);
}

/** The cell at each place of a table read as one line. */
const lineCellAt = (block: CellBlock): ((place: number) => CellValue) => cellAt(storedOf(sideLine(block)));

/** `studiesOf` where a table is stored: a study needs a number in both effects and variances, so only a stored
 *  side's places can hold one. */
function storedStudiesOf(effects: CellBlock, variances: CellBlock, labels: CellBlock | null): Read<Study[]> {
  if (labels !== null && !storedShapesAgree(effects, labels)) return VALUE_ERROR;
  const error = (labels === null ? [] : blockKeptCells(labels)).find(isSpreadsheetErrorValue);
  if (error !== undefined) return error;
  const [effectAt, varianceAt] = [lineCellAt(effects), lineCellAt(variances)];
  const places = [effects, variances].find(isSparse)?.places ?? [];
  const kept = places.flatMap((place) => {
    const [effect, variance] = [effectAt(place), varianceAt(place)];
    return isRangeNumber(effect) && isRangeNumber(variance) ? [{ place, effect: Number(effect), variance: Number(variance) }] : [];
  });
  const labelAt = labels === null ? null : lineCellAt(labels);
  return kept.map(({ place, effect, variance }, order) => ({ label: labelAt === null ? order + 1 : labelAt(place), effect, variance }));
}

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
