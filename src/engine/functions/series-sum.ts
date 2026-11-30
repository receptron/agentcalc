/**
 * SERIESSUM(x, n, m, coefficients). The coefficients are a range, a table or one value; a blank cell
 * of a range is 0, and any other value that is not a number is #VALUE!.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { isSoleReference } from "../spillCandidate";
import { seriesSum } from "./series-sum-math";
import { allRead, numberArg } from "./table-args";

const COEFFICIENTS = 3;

// Only a reference has blank cells; "" anywhere else is text (`SERIESSUM(2,0,1,"")`).
const asCoefficient =
  (blanksAreZero: boolean) =>
  (cell: CellValue): number | SpreadsheetError => {
    if (isSpreadsheetErrorValue(cell)) return cell;
    if (cell === "" && blanksAreZero) return 0;
    return typeof cell === "number" ? cell : VALUE_ERROR;
  };

function coefficientsArg(args: string[], context: FunctionContext): number[] | SpreadsheetError {
  const arg = requiredArg(context, args, COEFFICIENTS);
  const cells = context.getRangeGrid ? context.getRangeGrid(arg).flat() : [context.evaluateFormula(arg)];
  const coefficients = cells.map(asCoefficient(isSoleReference(arg)));
  return coefficients.find(isSpreadsheetErrorValue) ?? coefficients.filter((value): value is number => typeof value === "number");
}

const seriesSumHandler: FunctionHandler = (args, context) => {
  const scalars = allRead([0, 1, 2].map((index) => numberArg(args, context, index)));
  if (isSpreadsheetErrorValue(scalars)) return scalars;
  const coefficients = coefficientsArg(args, context);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const [x = 0, firstPower = 0, step = 0] = scalars;
  return seriesSum({ x, firstPower, step, coefficients });
};

functionRegistry.register({
  name: "SERIESSUM",
  handler: seriesSumHandler,
  minArgs: 4,
  maxArgs: 4,
  description: "Returns the sum of a power series: each coefficient times x to the power n, n+m, n+2m, …",
  examples: ["SERIESSUM(2, 1, 1, {1,2,3})"],
  category: "Mathematical",
});
