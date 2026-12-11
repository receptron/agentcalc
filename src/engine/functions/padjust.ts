/**
 * PADJUST: not an Excel or Google Sheets function; p-values adjusted for multiple comparisons, as
 * statsmodels' `multipletests` and R's `p.adjust` give them, laid out as the p-values are. The rules
 * live in padjust-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { firstError } from "../logicalValues";
import { CALC_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { adjustedPValues, adjustMethod, DEFAULT_ALPHA, DEFAULT_METHOD, type AdjustMethod } from "./padjust-math";
import { cellGrid, isLeftOut, optionalNumberArg, type Read } from "./table-args";

const METHOD_AT = 1;
const ALPHA_AT = 2;

/** PADJUST's method: "holm" (the default) or another of statsmodels' names PADJUST knows, in any case; anything else #VALUE!. */
function methodArg(args: string[], context: FunctionContext): AdjustMethod | SpreadsheetError {
  if (isLeftOut(args, METHOD_AT)) return DEFAULT_METHOD;
  const value = context.evaluateFormula(args[METHOD_AT] ?? "");
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? adjustMethod(value) : null) ?? VALUE_ERROR;
}

/** The two-stage method's alpha: 0.05 when left out, #NUM! outside (0, 1). */
function alphaArg(args: string[], context: FunctionContext): Read<number> {
  const alpha = optionalNumberArg(args, context, ALPHA_AT, DEFAULT_ALPHA);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  return alpha > 0 && alpha < 1 ? alpha : NUM_ERROR;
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

/** The adjusted p-values where the p-values were, a blank cell left blank. */
function adjustedGrid(grid: CellArray, method: AdjustMethod, alpha: number): CellArray {
  const adjusted = adjustedPValues(grid.flat().filter(isPValue), method, alpha);
  const state = { next: 0 };
  return grid.map((row) =>
    row.map((cell) => {
      if (isBlank(cell)) return cell;
      state.next += 1;
      return adjusted[state.next - 1] ?? cell;
    }),
  );
}

// PADJUST(p_values, [method], [alpha])
const padjustHandler: FunctionHandler = (args, context) => {
  const method = methodArg(args, context);
  if (isSpreadsheetErrorValue(method)) return method;
  const alpha = alphaArg(args, context);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  const grid = cellGrid(args, context, 0);
  return pValuesProblem(grid.flat()) ?? adjustedGrid(grid, method, alpha);
};

functionRegistry.register({
  name: "PADJUST",
  handler: padjustHandler,
  minArgs: 1,
  maxArgs: 3,
  description:
    'P-values adjusted for multiple comparisons, as statsmodels\' multipletests: "holm" (the default), "bonferroni", "sidak", "holm-sidak", "simes-hochberg" (or "hochberg") and "hommel" for the chance of any false discovery; "bh" or "fdr_bh" (Benjamini-Hochberg), "by" or "fdr_by" (Benjamini-Yekutieli) and "fdr_tsbh" (two-stage, at alpha, 0.05 by default) for the false discovery rate; each capped at 1, laid out as the p-values; blank cells stay blank and are not counted; spills (not an Excel function)',
  examples: ["PADJUST(B2:B20)", 'PADJUST(B2:B20, "bh")', 'PADJUST(B2:B20, "fdr_tsbh", 0.1)'],
  category: "Statistical",
  spills: true,
});
