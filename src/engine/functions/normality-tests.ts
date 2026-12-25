/**
 * FRIEDMAN.TEST, JARQUEBERA.TEST and ANDERSON.TEST: not Excel or Google Sheets functions; scipy.stats'
 * friedmanchisquare, jarque_bera and anderson (method="interpolate"). Each range is read once,
 * blank-aware, and the first error cell in argument order is the answer, as ANOVA.TEST reads them;
 * FRIEDMAN.TEST pairs its ranges by position, as WILCOXON.TEST pairs two, and its last TRUE spills the
 * statistic beside the p value. The rules live in normality-tests-math.ts.
 */

import { isRangeNumber } from "../numericCoercion";
import { functionRegistry, toNumber, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { wordArg } from "./wordArg";
import { overSamples, readRanges } from "./hypothesis-tests";
import { isLaidOut, readSides, sizeOf, storedOf, type PairSide } from "./pairSides";
import { cellAt } from "../sparseCells";
import { DETAIL_SPILLS } from "./testArgs";
import { testAnswer } from "./testResult";
import { withDetailFlag } from "./trailingWord";
import { ANDERSON_DISTRIBUTIONS, andersonDarling, friedman, jarqueBera } from "./normality-tests-math";
import { rangeNumbers } from "./statistical";

const MAX_TREATMENTS = 255;

/** The blocks of related samples: one per position where every range holds a number, a value from
 *  each range; ranges of different sizes have no pairing (#N/A). */
export function blocksOf(sides: PairSide[]): number[][] | SpreadsheetError {
  const size = sizeOf(sides[0] ?? []);
  if (sides.some((side) => sizeOf(side) !== size)) return NA_ERROR;
  const positions = sides.every(isLaidOut) ? laidOutPositions(sides, size) : storedPositions(sides);
  return positions.filter((cells) => cells.every(isRangeNumber)).map((cells) => cells.map(toNumber));
}

const laidOutPositions = (ranges: CellValue[][], size: number): CellValue[][] =>
  Array.from({ length: size }, (_, position) => ranges.map((range) => range[position] ?? ""));

/** The cells of every side at each place the first keeps: a place it does not keep is blank, so holds no block. */
function storedPositions(sides: PairSide[]): CellValue[][] {
  const readers = sides.map((side) => cellAt(storedOf(side)));
  return storedOf(sides[0] ?? []).places.map((place) => readers.map((at) => at(place)));
}

const friedmanHandler = withDetailFlag((detail): FunctionHandler => (args, context) => {
  const sides = readSides(args, context, args.length);
  if (isSpreadsheetErrorValue(sides)) return sides;
  const blocks = blocksOf(sides);
  return isSpreadsheetErrorValue(blocks) ? blocks : testAnswer(friedman(blocks), detail);
});

/** ANDERSON.TEST(range, [dist]): the range before the distribution's name. */
const andersonHandler: FunctionHandler = (args, context) => {
  const ranges = readRanges(args, context, 1);
  if (!Array.isArray(ranges)) return ranges;
  const distribution = wordArg(args, context, 1, ANDERSON_DISTRIBUTIONS, "norm");
  return isSpreadsheetErrorValue(distribution) ? distribution : andersonDarling(rangeNumbers(ranges[0] ?? []), distribution);
};

const NORMALITY_TESTS = [
  {
    name: "FRIEDMAN.TEST",
    ...DETAIL_SPILLS,
    handler: friedmanHandler,
    minArgs: 3,
    maxArgs: MAX_TREATMENTS + 1,
    description:
      "Returns the p value of the Friedman test that three or more related samples (one range per treatment, matched by position) come from the same distribution; a last TRUE spills the statistic and the p value, as scipy.stats.friedmanchisquare (not an Excel function)",
    examples: ["FRIEDMAN.TEST(B2:B20, C2:C20, D2:D20)", "FRIEDMAN.TEST(B2:B20, C2:C20, D2:D20, TRUE)"],
  },
  {
    name: "JARQUEBERA.TEST",
    handler: overSamples(
      () => 1,
      ([values = []]) => jarqueBera(values),
    ),
    minArgs: 1,
    maxArgs: 1,
    description:
      "Returns the p value of the Jarque-Bera test that a sample's skewness and kurtosis match a normal distribution's, as scipy.stats.jarque_bera (not an Excel function)",
    examples: ["JARQUEBERA.TEST(A2:A200)"],
  },
  {
    name: "ANDERSON.TEST",
    handler: andersonHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      'Returns the Anderson-Darling p value that a sample comes from a "norm" (the default) or "expon" distribution, interpolated between 0.01 and 0.15 as scipy.stats.anderson(method="interpolate") (not an Excel function)',
    examples: ["ANDERSON.TEST(A2:A50)", 'ANDERSON.TEST(A2:A50, "expon")'],
  },
];

NORMALITY_TESTS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
