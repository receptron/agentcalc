/**
 * SHIFT and RANKS: not Excel functions; they compute what pandas' `shift` and `rank` do, a value per
 * point along a row or a column. The rules live in series-order-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { asSeries, cellLineArg } from "./series-fill";
import { isRankMethod, ranked, shifted, type RankMethod } from "./series-order-math";
import { booleanArg, isLeftOut, optionalNumberArg, padArg, type Read } from "./table-args";
import { alongSeries } from "./time-series";

const ONE_PERIOD = 1;

// SHIFT(values, [periods], [fill_value])
const shiftHandler: FunctionHandler = (args, context) => {
  const line = cellLineArg(args, context, 0);
  if (isSpreadsheetErrorValue(line)) return line;
  const periods = optionalNumberArg(args, context, 1, ONE_PERIOD);
  if (typeof periods !== "number") return periods;
  const moved = shifted(line.cells, periods, padArg(args, context, 2));
  return isSpreadsheetErrorValue(moved) ? moved : alongSeries(asSeries(line), moved);
};

/** RANKS' method: "average" (the default), "min", "max", "first" or "dense", in any case; anything else #VALUE!. */
function methodArg(args: string[], context: FunctionContext): Read<RankMethod> {
  if (isLeftOut(args, 1)) return "average";
  const value = context.evaluateFormula(requiredArg(context, args, 1));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isRankMethod(name) ? name : VALUE_ERROR;
}

// RANKS(values, [method], [ascending])
const ranksHandler: FunctionHandler = (args, context) => {
  const line = cellLineArg(args, context, 0);
  if (isSpreadsheetErrorValue(line)) return line;
  const method = methodArg(args, context);
  if (isSpreadsheetErrorValue(method)) return method;
  const ascending = booleanArg(args, context, 2, true);
  if (isSpreadsheetErrorValue(ascending)) return ascending;
  const ranks = ranked(line.cells, method, ascending);
  return isSpreadsheetErrorValue(ranks) ? ranks : alongSeries(asSeries(line), ranks);
};

[
  {
    name: "SHIFT",
    handler: shiftHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Each point of a row or column takes the cell periods (default 1) before it, or after it for a negative distance, as pandas' shift; fill_value (default #N/A) where there is none; spills (not an Excel function)",
    examples: ["SHIFT(B2:B100)", "SHIFT(B2:B100, -1)", "SHIFT(B2:B100, 12, 0)"],
  },
  {
    name: "RANKS",
    handler: ranksHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'The rank of every number in a row or column, as pandas\' rank: ties by method "average" (default), "min", "max", "first" or "dense", ascending unless ascending is FALSE; a blank or #N/A ranks #N/A; spills (not an Excel function)',
    examples: ["RANKS(B2:B100)", 'RANKS(B2:B100, "dense", FALSE)'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
