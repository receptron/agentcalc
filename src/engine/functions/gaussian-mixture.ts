/**
 * GAUSSIAN.MIXTURE: not an Excel or Google Sheets function; a Gaussian mixture fitted as scikit-learn 1.10.0's
 * GaussianMixture(init_params="kmeans", random_state=seed) fits it, over a table's complete rows as KMEANS reads them.
 * The fit lives in gaussian-mixture-math.ts and gaussian-mixture-covariance-math.ts, the layout in
 * gaussian-mixture-table-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { COVARIANCE_TYPES } from "./gaussian-mixture-covariance-math";
import { MIXTURE_PARTS, mixtureTable } from "./gaussian-mixture-table-math";
import { mersenneTwister } from "./mt19937";
import { sampleSeed } from "./sample-math";
import { completeRowsArg, isLeftOut, numberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

// scikit-learn draws a fresh seed when random_state is None; a formula takes 0, as KMEANS and TREE, to answer the same each time.
const DEFAULT_SEED = 0;
const [DATA_AT, COUNT_AT, COVARIANCE_AT, PART_AT, SEED_AT] = [0, 1, 2, 3, 4];

/** The seed at `at` as KMEANS reads it (truncated, 0 to 2^32 − 1), and the word stream it begins. */
function streamArg(args: string[], context: FunctionContext, at: number): Read<() => number> {
  if (isLeftOut(args, at)) return mersenneTwister(DEFAULT_SEED);
  const seed = numberArg(args, context, at);
  const checked = isSpreadsheetErrorValue(seed) ? seed : sampleSeed(seed);
  return isSpreadsheetErrorValue(checked) ? checked : mersenneTwister(checked);
}

// GAUSSIAN.MIXTURE(data, k, [covariance], [part], [seed])
const mixtureHandler: FunctionHandler = (args, context) => {
  const data = completeRowsArg(args, context, DATA_AT);
  if (isSpreadsheetErrorValue(data)) return data;
  const count = numberArg(args, context, COUNT_AT);
  if (isSpreadsheetErrorValue(count)) return count;
  const type = wordArg(args, context, COVARIANCE_AT, COVARIANCE_TYPES, "full");
  if (isSpreadsheetErrorValue(type)) return type;
  const part = wordArg(args, context, PART_AT, MIXTURE_PARTS, "labels");
  if (isSpreadsheetErrorValue(part)) return part;
  const nextWord = streamArg(args, context, SEED_AT);
  if (isSpreadsheetErrorValue(nextWord)) return nextWord;
  return mixtureTable({ data, count: Math.trunc(count), type, part, nextWord });
};

functionRegistry.register({
  name: "GAUSSIAN.MIXTURE",
  handler: mixtureHandler,
  minArgs: 2,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    'Gaussian mixture as scikit-learn\'s GaussianMixture fits it by EM from a k-means start, over the rows holding a number in every column (a row with a blank, text or logical is left out and answered blank); covariance "full" (the default), "tied", "diag" or "spherical"; part "labels" (the default, from 0, a column beside the rows), "proba", "means", "covariances", "weights", "bic", "aic", "score", "converged" or "n_iter"; seed as KMEANS (0 when left out); #NUM! for fewer than two rows, k below 1 or above the rows, or an ill-defined covariance (not an Excel function)',
  examples: ["GAUSSIAN.MIXTURE(B2:C200, 3)", 'GAUSSIAN.MIXTURE(B2:C200, 2, "diag", "means")', 'GAUSSIAN.MIXTURE(B2:D300, 4, , "bic", 7)'],
});
