/**
 * DUMMIES: not an Excel or Google Sheets function; pandas' `get_dummies`, one 0/1 column per level
 * of a categorical column, so OLS, LOGIT, VIF and LINEST can take a category. The rules live in
 * dummies-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { dummyColumns } from "./dummies-math";
import { allRead, booleanArg, cellGridUnlessOversized } from "./table-args";
import { isSparse } from "./cellBlock";

const DROP_FIRST_AT = 1;
const HAS_HEADER_AT = 2;

// DUMMIES(column, [drop_first], [has_header])
const dummiesHandler: FunctionHandler = (args, context) => {
  const flags = allRead([booleanArg(args, context, DROP_FIRST_AT, false), booleanArg(args, context, HAS_HEADER_AT, false)]);
  if (isSpreadsheetErrorValue(flags)) return flags;
  const [dropFirst, hasHeader] = flags;
  const grid = cellGridUnlessOversized(args, context, 0);
  if (isSparse(grid) || grid.some((row) => row.length > 1)) return VALUE_ERROR;
  const cells = grid.map((row) => row[0] ?? "");
  return hasHeader
    ? dummyColumns(cells.slice(1), { dropFirst: dropFirst === true, name: cells[0] ?? "" })
    : dummyColumns(cells, { dropFirst: dropFirst === true });
};

functionRegistry.register({
  name: "DUMMIES",
  handler: dummiesHandler,
  minArgs: 1,
  maxArgs: 3,
  description:
    "One 0/1 column per level of a categorical column, as pandas' get_dummies: the levels sorted as SORT sorts them, under a header row of the levels (name_level when has_header is TRUE); a blank cell's row is all 0; drop_first leaves the first level out; spills (not an Excel function)",
  examples: ["DUMMIES(B2:B100)", "DUMMIES(B1:B100, TRUE, TRUE)"],
  category: "Statistical",
  spills: true,
});
