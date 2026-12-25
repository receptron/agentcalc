/**
 * PADJUST: not an Excel or Google Sheets function; p-values adjusted for multiple comparisons, as
 * statsmodels' `multipletests` and R's `p.adjust` give them, or their local false discovery rates as
 * `local_fdr_correction` gives them, laid out as the p-values are. The rules live in padjust-math.ts
 * and local-fdr-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { firstError } from "../logicalValues";
import { CALC_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { adjustedPValues, adjustMethod, DEFAULT_ALPHA, DEFAULT_METHOD, type AdjustMethod } from "./padjust-math";
import { DEFAULT_NULL_SHARE, isLocalFdrName, localFdr } from "./local-fdr-math";
import { cellGridUnlessOversized, isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { blockKeptCells, isSparse } from "./cellBlock";

const METHOD_AT = 1;
const ALPHA_AT = 2;
const LOCAL_FDR = "lfdr";

type PadjustMethod = AdjustMethod | typeof LOCAL_FDR;

/** A method name PADJUST knows, in any case: statsmodels' multipletests names or the local FDR's; null for any other. */
const padjustMethod = (name: string): PadjustMethod | null => (isLocalFdrName(name) ? LOCAL_FDR : adjustMethod(name));

/** PADJUST's method: "holm" (the default) or another name PADJUST knows; anything else #VALUE!. */
function methodArg(args: string[], context: FunctionContext): PadjustMethod | SpreadsheetError {
  if (isLeftOut(args, METHOD_AT)) return DEFAULT_METHOD;
  const value = context.evaluateFormula(args[METHOD_AT] ?? "");
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? padjustMethod(value) : null) ?? VALUE_ERROR;
}

/** The third argument: the local FDR's share of true nulls π₀ (1 when left out, #NUM! outside (0, 1]), else the two-stage method's alpha (0.05, #NUM! outside (0, 1)). */
function thirdArg(args: string[], context: FunctionContext, method: PadjustMethod): Read<number> {
  const localFdrShare = method === LOCAL_FDR;
  const value = optionalNumberArg(args, context, ALPHA_AT, localFdrShare ? DEFAULT_NULL_SHARE : DEFAULT_ALPHA);
  if (isSpreadsheetErrorValue(value)) return value;
  return value > 0 && (value < 1 || (localFdrShare && value === 1)) ? value : NUM_ERROR;
}

const isBlank = (cell: CellValue): boolean => cell === "";
const isPValue = (cell: CellValue): cell is number => typeof cell === "number" && cell >= 0 && cell <= 1;

/** Why the cells hold no list of p-values: an error among them, text or a logical (#VALUE!), a number outside [0, 1] (#NUM!), or none at all (#CALC!). */
function pValuesProblem(cells: readonly CellValue[]): SpreadsheetError | null {
  const given = cells.filter((cell) => !isBlank(cell));
  const failed = firstError(given);
  if (failed) return failed;
  if (given.some((cell) => typeof cell !== "number")) return VALUE_ERROR;
  if (!given.every(isPValue)) return NUM_ERROR;
  return given.length === 0 ? CALC_ERROR : null;
}

/** The adjusted p-values (or local FDRs) in the order given. */
const adjustedList = (pValues: number[], method: PadjustMethod, third: number): number[] =>
  method === LOCAL_FDR ? localFdr(pValues, third) : adjustedPValues(pValues, method, third);

/** The adjusted p-values where the p-values were, a blank cell left blank. */
function adjustedGrid(grid: CellArray, method: PadjustMethod, third: number): CellArray {
  const adjusted = adjustedList(grid.flat().filter(isPValue), method, third);
  const state = { next: 0 };
  return grid.map((row) =>
    row.map((cell) => {
      if (isBlank(cell)) return cell;
      state.next += 1;
      return adjusted[state.next - 1] ?? cell;
    }),
  );
}

// PADJUST(p_values, [method], [alpha or null_proportion])
const padjustHandler: FunctionHandler = (args, context) => {
  const method = methodArg(args, context);
  if (isSpreadsheetErrorValue(method)) return method;
  const third = thirdArg(args, context, method);
  if (isSpreadsheetErrorValue(third)) return third;
  const grid = cellGridUnlessOversized(args, context, 0);
  return pValuesProblem(blockKeptCells(grid)) ?? (isSparse(grid) ? NUM_ERROR : adjustedGrid(grid, method, third));
};

functionRegistry.register({
  name: "PADJUST",
  handler: padjustHandler,
  minArgs: 1,
  maxArgs: 3,
  description:
    'P-values adjusted for multiple comparisons, as statsmodels\' multipletests: "holm" (the default), "bonferroni", "sidak", "holm-sidak", "simes-hochberg" (or "hochberg") and "hommel" for the chance of any false discovery; "bh" or "fdr_bh" (Benjamini-Hochberg), "by" or "fdr_by" (Benjamini-Yekutieli) and "fdr_tsbh" (two-stage, at alpha, 0.05 by default) for the false discovery rate; "lfdr" or "local_fdr" for each p-value\'s local false discovery rate as statsmodels\' local_fdr_correction (Grenander density, the third argument the share of true nulls, 1 by default; a p-value of 0 gets 0, where statsmodels refuses it); each capped at 1, laid out as the p-values; blank cells stay blank and are not counted; spills (not an Excel function)',
  examples: ["PADJUST(B2:B20)", 'PADJUST(B2:B20, "bh")', 'PADJUST(B2:B20, "fdr_tsbh", 0.1)', 'PADJUST(B2:B20, "lfdr", 0.8)'],
  category: "Statistical",
  spills: true,
});
