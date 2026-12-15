/**
 * SPLINEFEATURES: not an Excel or Google Sheets function; scikit-learn's SplineTransformer fitted on and
 * applied to the table's complete rows. The rules live in spline-features-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { alignedRows, completeRows } from "./completeRows";
import { splineCount, splineRows, splineSettingsFit } from "./spline-features-math";
import { cellGrid, numberArg } from "./table-args";

const [KNOTS_AT, DEGREE_AT] = [1, 2];

// SPLINEFEATURES(x, n_knots, degree)
const splineFeaturesHandler: FunctionHandler = (args, context) => {
  const data = completeRows(cellGrid(args, context, 0));
  if (isSpreadsheetErrorValue(data)) return data;
  const knotCount = numberArg(args, context, KNOTS_AT);
  if (isSpreadsheetErrorValue(knotCount)) return knotCount;
  const degree = numberArg(args, context, DEGREE_AT);
  if (isSpreadsheetErrorValue(degree)) return degree;
  const options = { knotCount, degree };
  const fit = splineSettingsFit(options, data.rows.length, data.width, data.height);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const rows = splineRows(data.rows, options).map((row) => row.map(finiteOrNum));
  return alignedRows(rows, data, data.width * splineCount(options));
};

functionRegistry.register({
  name: "SPLINEFEATURES",
  handler: splineFeaturesHandler,
  minArgs: 3,
  maxArgs: 3,
  description:
    "The B-spline basis of each column of the rows holding a number in every column (others left out, answering blank), as scikit-learn's SplineTransformer: n_knots uniform knots from the column's least to its greatest value, splines of the given degree, n_knots + degree - 1 columns per input column side by side; a constant column answers zeros; spills (not an Excel function)",
  examples: ["SPLINEFEATURES(B2:B200, 5, 3)", "SPLINEFEATURES(B2:C200, 4, 2)"],
  category: "Statistical",
  spills: true,
});
