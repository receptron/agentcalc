/**
 * SCALE: not an Excel or Google Sheets function; scikit-learn's MinMaxScaler, MaxAbsScaler, RobustScaler and
 * QuantileTransformer, each column fitted on its own over the table's complete rows. The rules live in
 * scale-math.ts and quantile-scale-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { alignedRows, completeRows } from "./completeRows";
import { columnScaler, SCALE_METHODS, scaledRows, type ScaleRange } from "./scale-math";
import { allRead, cellGrid, isLeftOut, numberCellsArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const METHOD_AT = 1;
const RANGE_AT = 2;

/** The range argument: two numbers, undefined when left out; another count of cells is #VALUE!. */
function rangeArg(args: string[], context: FunctionContext): Read<ScaleRange> | undefined {
  if (isLeftOut(args, RANGE_AT)) return undefined;
  const numbers = allRead(numberCellsArg(args, context, RANGE_AT).flat());
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const [low, high] = numbers;
  return numbers.length === 2 && low !== undefined && high !== undefined ? [low, high] : VALUE_ERROR;
}

// SCALE(data, method, [range])
const scaleHandler: FunctionHandler = (args, context) => {
  const data = completeRows(cellGrid(args, context, 0));
  if (isSpreadsheetErrorValue(data)) return data;
  const method = wordArg(args, context, METHOD_AT, SCALE_METHODS, "minmax");
  if (isSpreadsheetErrorValue(method)) return method;
  const range = rangeArg(args, context);
  if (isSpreadsheetErrorValue(range)) return range;
  const scaler = columnScaler(method, range);
  if (isSpreadsheetErrorValue(scaler)) return scaler;
  return data.rows.length === 0 ? NUM_ERROR : alignedRows(scaledRows(data.rows, scaler), data, data.width);
};

functionRegistry.register({
  name: "SCALE",
  handler: scaleHandler,
  minArgs: 2,
  maxArgs: 3,
  description:
    'Each column of the rows holding a number in every column (others left out, answering blank) rescaled on its own, as scikit-learn: method "minmax" (range {low,high}, default {0,1}), "maxabs", "robust" (centred on the median, over the spread between the range\'s percentiles, default {25,75}), "quantile" (to a uniform share from 0 to 1) or "quantile_normal" (to a standard normal score); a constant column answers as scikit-learn answers it; spills (not an Excel function)',
  examples: ['SCALE(B2:E200, "robust")', 'SCALE(B2:E200, "minmax", {-1,1})', 'SCALE(B2:B500, "quantile_normal")'],
  category: "Statistical",
  spills: true,
});
