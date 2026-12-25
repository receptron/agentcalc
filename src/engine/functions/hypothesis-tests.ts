/**
 * The tests that answer a p value: F.TEST, Z.TEST and CHISQ.TEST as Excel has them, and
 * MANNWHITNEY.TEST, WILCOXON.TEST, KS.TEST and SHAPIRO.TEST, which Excel, LibreOffice
 * and Google Sheets do not have. Each range is read once, blank-aware, and the first error cell
 * in argument order is the answer; the rules live in hypothesis-tests-math.ts. The rank tests take
 * scipy's alternative, and those but F.TEST, Z.TEST and CHISQ.TEST a last flag that spills the
 * statistic beside the p value (testResult.ts).
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import type { FisherAlternative } from "./fisher-exact-math";
import { referenceBounds } from "./reference-math";
import { numberArg } from "./distribution-args";
import { rangeNumbers } from "./statistical";
import { isLaidOut, pairedSides, readSides, sizeOf, valuesOf, type PairSide } from "./pairSides";
import { allRead, booleanArg, type Read } from "./table-args";
import { inReadOrder, readsTableFirst } from "./tableReadOrder";
import { namedFamily, oneSampleTest, PARAMETERS_AT } from "./distribution-fit-args";
import { FAMILIES_TEXT } from "./distribution-fit-families";
import { chiSquareTest, fTest, kolmogorovSmirnovTest, mannWhitneyTest, shapiroWilkTest, wilcoxonTest, zTest, type TableShape } from "./hypothesis-tests-math";
import { DETAIL_SPILLS, singleValueAt, testOptions } from "./testArgs";
import { testAnswer, type TestOutcome } from "./testResult";

/** The cells of the first `count` arguments, each range read once, or the first error among them. A reference too
 *  large to lay out gives only its stored cells, so a reader pairing by position reads `readSides` instead. */
export function readRanges(args: string[], context: FunctionContext, count: number): CellValue[][] | SpreadsheetError {
  const sides = readSides(args, context, count);
  return isSpreadsheetErrorValue(sides) ? sides : sides.map((side) => (isLaidOut(side) ? side : [...side.values]));
}

/** A test over the numbers of each of its range arguments. */
export const overSamples =
  (count: (args: string[]) => number, rule: (samples: number[][]) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const ranges = readRanges(args, context, count(args));
    return Array.isArray(ranges) ? rule(ranges.map(rangeNumbers)) : ranges;
  };

const twoSamples = (rule: (first: number[], second: number[]) => CellValue): FunctionHandler =>
  overSamples(
    () => 2,
    ([first = [], second = []]) => rule(first, second),
  );

/** (sample1, sample2, [alternative], [detail]): the two samples read first, then the options. */
export const twoSampleTest =
  (rule: (first: number[], second: number[], alternative: FisherAlternative) => TestOutcome): FunctionHandler =>
  (args, context) => {
    const ranges = readRanges(args, context, 2);
    if (!Array.isArray(ranges)) return ranges;
    const options = testOptions(args, context, 2);
    if (isSpreadsheetErrorValue(options)) return options;
    const [first = [], second = []] = ranges.map(rangeNumbers);
    return testAnswer(rule(first, second, options.alternative), options.detail);
  };

/** KS.TEST(sample, sample, [alternative], [detail]); KS.TEST(sample, "dist", [params]) the one-sample
 *  test's p value when the second argument is text naming one of DIST.FIT's distributions, with nothing
 *  after the parameters (#VALUE!). */
const ksTestHandler: FunctionHandler = (args, context) => {
  const family = namedFamily(args, context);
  if (family === null) return twoSampleTest(kolmogorovSmirnovTest)(args, context);
  if (args.length > PARAMETERS_AT + 1) return VALUE_ERROR;
  const result = oneSampleTest(args, context, family);
  return isSpreadsheetErrorValue(result) ? result : result.pvalue;
};

/** x, then sigma, both before the cells when they are a reference. */
const zTestHandler: FunctionHandler = (args, context) => {
  const read = inReadOrder(
    readsTableFirst(requiredArg(context, args, 0)),
    () => readRanges(args, context, 1),
    () => allRead([numberArg(args, context, 1), ...(args.length > 2 ? [numberArg(args, context, 2)] : [])]),
  );
  if (isSpreadsheetErrorValue(read)) return read;
  const [[cells = []], [x = 0, sigma]] = read;
  return zTest(rangeNumbers(cells), x, sigma);
};

/** The rows and columns of a range argument; anything that is not a reference reads as one row. */
function tableShape(arg: string, cellCount: number): TableShape {
  const bounds = referenceBounds(arg);
  return bounds ? { rows: bounds.endRow - bounds.startRow + 1, columns: bounds.endCol - bounds.startCol + 1 } : { rows: 1, columns: cellCount };
}

/** CHISQ.TEST(actual, expected): the two tables must have the same shape (#N/A otherwise), and
 *  the cells where both hold a number are compared. */
const chiSquareTestHandler: FunctionHandler = (args, context) => {
  const sides = readSides(args, context, 2);
  if (isSpreadsheetErrorValue(sides)) return sides;
  const [observed = [], expected = []] = sides;
  const [observedShape, expectedShape] = [
    tableShape(requiredArg(context, args, 0), sizeOf(observed)),
    tableShape(requiredArg(context, args, 1), sizeOf(expected)),
  ];
  if (observedShape.rows !== expectedShape.rows || observedShape.columns !== expectedShape.columns) return NA_ERROR;
  const pairs = pairedSides(observed, expected);
  return "ys" in pairs ? chiSquareTest(pairs.ys, pairs.xs, observedShape) : pairs;
};

/** The values of one range, or the differences of the rows of two where both hold a number, as
 *  T.TEST's paired type pairs them. */
function differencesOf([first = [], second]: PairSide[]): Read<number[]> {
  if (second === undefined) return rangeNumbers(valuesOf(first));
  const pairs = pairedSides(first, second);
  return "ys" in pairs ? pairs.ys.map((y, index) => y - (pairs.xs[index] ?? 0)) : pairs;
}

/** A second argument that is a single text or logical value starts WILCOXON.TEST's options. */
const startsOptions = (value: FormulaValue | undefined): boolean => typeof value === "string" || typeof value === "boolean";

/** WILCOXON.TEST(range, [range2], [alternative], [detail]) tests the values against 0, or the
 *  differences of the two ranges. */
const wilcoxonHandler: FunctionHandler = (args, context) => {
  const second = args.length > 1 ? singleValueAt(args, context, 1) : undefined;
  const sampleCount = args.length > 1 && !startsOptions(second) ? 2 : 1;
  const sides = readSides(args, context, sampleCount);
  if (isSpreadsheetErrorValue(sides)) return sides;
  const options = testOptions(args, context, sampleCount, sampleCount === 1 ? second : undefined);
  if (isSpreadsheetErrorValue(options)) return options;
  const differences = differencesOf(sides);
  return isSpreadsheetErrorValue(differences) ? differences : testAnswer(wilcoxonTest(differences, options.alternative), options.detail);
};

/** SHAPIRO.TEST(range, [detail]). */
const shapiroHandler: FunctionHandler = (args, context) => {
  const ranges = readRanges(args, context, 1);
  if (!Array.isArray(ranges)) return ranges;
  const detail = booleanArg(args, context, 1);
  return isSpreadsheetErrorValue(detail) ? detail : testAnswer(shapiroWilkTest(rangeNumbers(ranges[0] ?? [])), detail);
};

interface TestFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
  spills?: boolean;
  answersTableFor?: (call: string) => boolean;
}

const TEST_FUNCTIONS: TestFunction[] = [
  {
    name: "F.TEST",
    handler: twoSamples(fTest),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the two-tailed p-value of an F-test that two samples have the same variance",
    examples: ["F.TEST(A2:A20, B2:B20)"],
  },
  {
    name: "Z.TEST",
    handler: zTestHandler,
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the one-tailed p-value of a z-test that the mean exceeds x",
    examples: ["Z.TEST(A2:A20, 4)", "Z.TEST(A2:A20, 4, 1.5)"],
  },
  {
    name: "CHISQ.TEST",
    handler: chiSquareTestHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the p-value of a chi-square test of observed against expected counts",
    examples: ["CHISQ.TEST(B2:C4, E2:F4)"],
  },
  {
    name: "MANNWHITNEY.TEST",
    ...DETAIL_SPILLS,
    handler: twoSampleTest(mannWhitneyTest),
    minArgs: 2,
    maxArgs: 4,
    description:
      'Returns the p-value of the Mann-Whitney U test of two independent samples, "two-sided" (the default), "less" or "greater"; detail TRUE spills the statistic U1 and the p-value, as scipy.stats.mannwhitneyu',
    examples: ["MANNWHITNEY.TEST(A2:A20, B2:B20)", 'MANNWHITNEY.TEST(A2:A20, B2:B20, "less", TRUE)'],
  },
  {
    name: "WILCOXON.TEST",
    ...DETAIL_SPILLS,
    handler: wilcoxonHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      'Returns the p-value of the Wilcoxon signed-rank test, of one sample against 0 or of paired differences, "two-sided" (the default), "less" or "greater"; detail TRUE spills the statistic and the p-value, as scipy.stats.wilcoxon',
    examples: ["WILCOXON.TEST(A2:A20)", "WILCOXON.TEST(A2:A20, B2:B20)", 'WILCOXON.TEST(A2:A20, B2:B20, "greater", TRUE)'],
  },
  {
    name: "KS.TEST",
    ...DETAIL_SPILLS,
    handler: ksTestHandler,
    minArgs: 2,
    maxArgs: 4,
    description: `Returns the p-value of the two-sample Kolmogorov-Smirnov test, "two-sided" (the default), "less" or "greater", detail TRUE spilling the statistic D and the p-value as scipy.stats.ks_2samp; with a distribution named instead of the second sample (${FAMILIES_TEXT}) and optionally its parameters, the one-sample test's p-value as KS.1SAMP gives it`,
    examples: ["KS.TEST(A2:A20, B2:B20)", 'KS.TEST(A2:A20, B2:B20, "less", TRUE)', 'KS.TEST(A2:A20, "norm", {0, 1})'],
  },
  {
    name: "SHAPIRO.TEST",
    ...DETAIL_SPILLS,
    handler: shapiroHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Returns the p-value of the Shapiro-Wilk test that a sample comes from a normal distribution; detail TRUE spills the statistic W and the p-value, as scipy.stats.shapiro",
    examples: ["SHAPIRO.TEST(A2:A50)", "SHAPIRO.TEST(A2:A50, TRUE)"],
  },
];

TEST_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
