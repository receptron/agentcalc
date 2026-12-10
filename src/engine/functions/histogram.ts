/**
 * HISTOGRAM: not an Excel function; numpy's `histogram(x, bins=…, density=…)` over the numbers of a
 * range or array, read as AVERAGE reads them, with numpy's rules for choosing the bins. The rules live
 * in histogram-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { isListArgument, numberList } from "./binning";
import { BIN_RULES, histogram, type BinsChoice } from "./histogram-math";
import { collectNumbersOrError } from "./statistical";
import { booleanArg, isLeftOut, type Read } from "./table-args";

const BINS_AT = 1;
const DENSITY_AT = 2;

/** The bins argument: left out, "auto"; a row or column, the edges; a number, that many equal bins; a word, numpy's rule of that name. */
function binsArg(args: string[], context: FunctionContext): Read<BinsChoice> {
  if (isLeftOut(args, BINS_AT)) return { kind: "rule", rule: "auto" };
  if (isListArgument(requiredArg(context, args, BINS_AT).trim())) {
    const edges = numberList(args, context, BINS_AT);
    return isSpreadsheetErrorValue(edges) ? edges : { kind: "edges", edges };
  }
  const value = context.evaluateFormula(requiredArg(context, args, BINS_AT));
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "number") return { kind: "count", count: value };
  const rule = typeof value === "string" ? BIN_RULES.find((name) => name === value.toLowerCase()) : undefined;
  return rule ? { kind: "rule", rule } : VALUE_ERROR;
}

// HISTOGRAM(data, [bins], [density]): data, then bins, then density; the first error is the answer.
const histogramHandler: FunctionHandler = (args, context) => {
  const values = collectNumbersOrError([requiredArg(context, args, 0)], context);
  if (isSpreadsheetErrorValue(values)) return values;
  const bins = binsArg(args, context);
  if (isSpreadsheetErrorValue(bins)) return bins;
  const density = booleanArg(args, context, DENSITY_AT, false);
  return isSpreadsheetErrorValue(density) ? density : histogram(values, bins, density);
};

functionRegistry.register({
  name: "HISTOGRAM",
  handler: histogramHandler,
  minArgs: 1,
  maxArgs: 3,
  category: "Statistical",
  spills: true,
  description:
    'Bins the numbers in data as numpy\'s histogram: bins is a rule ("auto", the default, "fd", "sturges", "scott", "rice", "sqrt" or "doane") choosing equal bins over the data\'s range, a number of equal bins, or a row/column of rising edges; each bin holds its left edge, the last its right edge too; spills a header and each bin\'s left edge, right edge and count, or its density when density is TRUE (not an Excel function)',
  examples: ["HISTOGRAM(B2:B100)", 'HISTOGRAM(B2:B100, "fd")', "HISTOGRAM(B2:B100, {0,10,20,50}, TRUE)"],
});
