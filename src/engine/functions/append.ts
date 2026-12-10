/**
 * APPEND: not an Excel function; tables with header rows stacked by header name, as pandas'
 * `concat(join=, ignore_index=True)` and Power Query's Append stack them. The rules live in
 * append-math.ts.
 */

import { fitsInSheet } from "../cellArray";
import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { NUM_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { APPEND_JOINS, appended, type AppendJoin } from "./append-math";
import { cellGrid, isOneValueArgument, type Read } from "./table-args";
import { wordArg } from "./wordArg";

/** Whether the last argument is the join: one value rather than a reference or an array, after at least one table. */
const endsWithJoin = (args: string[]): boolean => args.length > 1 && isOneValueArgument(args.at(-1)?.trim() ?? "");

/** The join: "outer" when there is none, else the last argument in any case (#VALUE! for another word). */
const joinArg = (args: string[], context: FunctionContext): Read<AppendJoin> =>
  endsWithJoin(args) ? wordArg(args, context, args.length - 1, APPEND_JOINS, "outer") : "outer";

// APPEND(table1, [table2], …, [join])
const appendHandler: FunctionHandler = (args, context) => {
  const join = joinArg(args, context);
  if (isSpreadsheetErrorValue(join)) return join;
  const tableCount = endsWithJoin(args) ? args.length - 1 : args.length;
  const tables = args.slice(0, tableCount).map((_, index) => cellGrid(args, context, index));
  const answer = appended(tables, join);
  if (isSpreadsheetErrorValue(answer)) return answer;
  return fitsInSheet(answer.length, answer[0]?.length ?? 0) ? answer : NUM_ERROR;
};

functionRegistry.register({
  name: "APPEND",
  handler: appendHandler,
  minArgs: 1,
  maxArgs: 255,
  category: "Lookup & Reference",
  spills: true,
  description:
    'Stacks tables with header rows by header name, as pandas\' concat and Power Query\'s Append: join "outer" (the default) keeps every header in the order first seen, blank where a table lacks it; "inner" only the headers every table has, in the first table\'s order; spills one header row then every table\'s rows (not an Excel function)',
  examples: ['APPEND(Jan!A1:D50, Feb!A1:E60)', 'APPEND(Jan!A1:D50, Feb!A1:E60, Mar!A1:D40, "inner")'],
});
