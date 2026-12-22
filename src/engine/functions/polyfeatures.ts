/**
 * POLYFEATURES: not an Excel or Google Sheets function; scikit-learn's PolynomialFeatures over the table's
 * complete rows, under a header naming each column. The rules live in polynomial-features-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { alignedRows } from "./completeRows";
import { polynomialNames, polynomialRow, polynomialSettings } from "./polynomial-features-math";
import { allRead, booleanArg, completeRowsArg, numberArg } from "./table-args";

const [DEGREE_AT, INTERACTION_AT, BIAS_AT] = [1, 2, 3];

// POLYFEATURES(data, degree, [interaction_only], [include_bias])
const polyFeaturesHandler: FunctionHandler = (args, context) => {
  const data = completeRowsArg(args, context, 0);
  if (isSpreadsheetErrorValue(data)) return data;
  const degree = numberArg(args, context, DEGREE_AT);
  if (isSpreadsheetErrorValue(degree)) return degree;
  const flags = allRead([booleanArg(args, context, INTERACTION_AT, false), booleanArg(args, context, BIAS_AT, true)]);
  if (isSpreadsheetErrorValue(flags)) return flags;
  const [interactionOnly = false, includeBias = true] = flags;
  if (data.rows.length === 0) return NUM_ERROR;
  const settings = polynomialSettings({ degree, interactionOnly, includeBias }, data.width, data.height);
  if (isSpreadsheetErrorValue(settings)) return settings;
  const names = polynomialNames(data.width, settings);
  const rows = data.rows.map((row) => polynomialRow(row, settings).map(finiteOrNum));
  const aligned = alignedRows(rows, data, names.length);
  return isSpreadsheetErrorValue(aligned) ? aligned : [names, ...aligned];
};

functionRegistry.register({
  name: "POLYFEATURES",
  handler: polyFeaturesHandler,
  minArgs: 2,
  maxArgs: 4,
  description:
    "The polynomial features of the rows holding a number in every column (others left out, answering blank), as scikit-learn's PolynomialFeatures: a bias column of 1 (unless include_bias is FALSE), each column, then every product of columns up to degree, products of distinct columns only when interaction_only is TRUE, in scikit-learn's order under a header naming each (x0, x0^2, x0 x1); spills (not an Excel function)",
  examples: ["POLYFEATURES(B2:C100, 2)", "POLYFEATURES(B2:D100, 3, TRUE, FALSE)"],
  category: "Statistical",
  spills: true,
});
