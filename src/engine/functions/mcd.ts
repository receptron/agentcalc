/**
 * MCD: not an Excel or Sheets function; scikit-learn's MinCovDet over a table's complete rows, a robust location and covariance
 * and the distances and outliers they give. The rules live in mcd-cstep-math.ts, mcd-math.ts and mcd-table-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { MCD_PARTS, mcdTable } from "./mcd-table-math";
import { mersenneTwister } from "./mt19937";
import { sampleSeed } from "./sample-math";
import { completeRowsArg, isLeftOut, numberArg } from "./table-args";
import { wordArg } from "./wordArg";

// The seed the random starts are drawn from when none is given, as KMEANS, so a formula without one answers the same each time.
const DEFAULT_SEED = 0;
const PLACES = { data: 0, part: 1, seed: 2, fraction: 3 } as const;

/** A seed as numpy takes one: a whole number from 0 to 2^32 − 1, else #NUM!. */
const wholeSeed = (value: number): number | SpreadsheetError => (Number.isInteger(value) ? sampleSeed(value) : NUM_ERROR);

// MCD(data, [part], [seed], [support_fraction])
const mcdHandler: FunctionHandler = (args, context) => {
  const data = completeRowsArg(args, context, PLACES.data);
  if (isSpreadsheetErrorValue(data)) return data;
  const part = wordArg(args, context, PLACES.part, MCD_PARTS, "covariance");
  if (isSpreadsheetErrorValue(part)) return part;
  const seedValue = isLeftOut(args, PLACES.seed) ? DEFAULT_SEED : numberArg(args, context, PLACES.seed);
  const seed = isSpreadsheetErrorValue(seedValue) ? seedValue : wholeSeed(seedValue);
  if (isSpreadsheetErrorValue(seed)) return seed;
  const fraction = isLeftOut(args, PLACES.fraction) ? null : numberArg(args, context, PLACES.fraction);
  if (isSpreadsheetErrorValue(fraction)) return fraction;
  return mcdTable({ data, part, fraction, nextWord: mersenneTwister(seed) });
};

functionRegistry.register({
  name: "MCD",
  handler: mcdHandler,
  minArgs: 1,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    'Minimum covariance determinant as scikit-learn\'s MinCovDet(support_fraction, random_state=seed) over the rows holding a number in every column (a row with a blank, text or logical is left out and answered blank): part "covariance" (the default, the reweighted robust covariance), "location" (its centre, a row), "distance" (each row\'s robust Mahalanobis distance), "outliers" (TRUE where the squared distance reaches the chi-square\'s upper 2.5% point) or "support" (TRUE for the rows the reweighted estimate rests on); seed a whole number from 0 to 2^32 − 1, 0 when left out; #NUM! for fewer than two rows, a support fraction outside (0, 1] or a singular covariance; spills (not an Excel function)',
  examples: ["MCD(B2:D100)", 'MCD(B2:D100, "outliers")', 'MCD(B2:D100, "distance", 42)', 'MCD(B2:D100, "location", , 0.75)'],
});
