/**
 * KFOLD: not an Excel or Google Sheets function; scikit-learn's KFold, each row's fold number for
 * cross-validation. The rule lives in kfold-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { foldNumbers, foldsFit } from "./kfold-math";
import { sampleSeed } from "./sample-math";
import { isLeftOut, numberArg, type Read } from "./table-args";

const [ROWS_AT, FOLDS_AT, SEED_AT] = [0, 1, 2];

/** The shuffle seed, read as SAMPLE reads a seed; left out, the rows keep their order. */
function shuffleSeedArg(args: string[], context: FunctionContext): Read<number> | undefined {
  if (isLeftOut(args, SEED_AT)) return undefined;
  const value = numberArg(args, context, SEED_AT);
  return isSpreadsheetErrorValue(value) ? value : sampleSeed(value);
}

// KFOLD(n, k, [shuffle_seed])
const kFoldHandler: FunctionHandler = (args, context) => {
  const rows = numberArg(args, context, ROWS_AT);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const folds = numberArg(args, context, FOLDS_AT);
  if (isSpreadsheetErrorValue(folds)) return folds;
  const seed = shuffleSeedArg(args, context);
  if (isSpreadsheetErrorValue(seed)) return seed;
  const fit = foldsFit(rows, folds);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return foldNumbers(rows, folds, seed).map((fold) => [fold]);
};

functionRegistry.register({
  name: "KFOLD",
  handler: kFoldHandler,
  minArgs: 2,
  maxArgs: 3,
  description:
    "Each of n rows' cross-validation fold, numbered 1 to k, as scikit-learn's KFold: the rows in order, or shuffled as KFold(shuffle=True, random_state=shuffle_seed) shuffles them, cut into k folds, the first n mod k one row longer; spills a column (not an Excel function)",
  examples: ["KFOLD(200, 5)", "KFOLD(200, 5, 42)"],
  category: "Statistical",
  spills: true,
});
