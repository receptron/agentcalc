/**
 * LTTB(x, y, n): not an Excel function; Largest-Triangle-Three-Buckets downsampling for charting, as DuckDB's `lttb`
 * aggregate. The rules live in lttb-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { lttb } from "./lttb-math";
import { numberArg } from "./table-args";
import { seriesArg } from "./time-series";

const COUNT_AT = 2;
const FEWEST_POINTS = 2;

const isAscending = (values: readonly number[]): boolean => values.every((value, at) => at === 0 || value >= (values[at - 1] ?? value));

// LTTB(x, y, n)
const lttbHandler: FunctionHandler = (args, context) => {
  const xs = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const ys = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(ys)) return ys;
  if (ys.values.length !== xs.values.length) return VALUE_ERROR;
  const count = numberArg(args, context, COUNT_AT);
  if (isSpreadsheetErrorValue(count)) return count;
  if (!Number.isInteger(count) || count < FEWEST_POINTS || !isAscending(xs.values)) return NUM_ERROR;
  const points = xs.values.map((x, at) => ({ x, y: ys.values[at] ?? 0 }));
  return lttb(points, count).map(({ x, y }) => [x, y]);
};

functionRegistry.register({
  name: "LTTB",
  handler: lttbHandler,
  minArgs: 3,
  maxArgs: 3,
  category: "Statistical",
  spills: true,
  description:
    "At most n (a whole number, 2 or more) of the points (x, y), x in ascending order, chosen by Largest-Triangle-Three-Buckets to keep a chart's shape, as DuckDB's lttb: the first and last, and from each of n − 2 equal buckets the point making the largest triangle with the point kept before it and the next bucket's average; spills x and y columns (not an Excel function)",
  examples: ["LTTB(A2:A10001, B2:B10001, 500)"],
});
