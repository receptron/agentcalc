/**
 * PRODUCT, SUMSQ, SUMX2MY2, SUMX2PY2, SUMXMY2, QUOTIENT, MROUND, EVEN, ODD, FACT, FACTDOUBLE, COMBIN, COMBINA, MULTINOMIAL, PERMUT, GCD, LCM and the
 * trigonometric and hyperbolic functions. The rules live in integer-math.ts and trigonometry-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import type { CellValue } from "../types";
import { NA_ERROR, NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { denseCells, type SparseCells } from "../sparseCells";
import { firstErrorOf, keptPairs } from "../sparseProducts";
import { isSoleReference } from "../spillCandidate";
import { overNumbers, overWholeNumbers } from "./statistical";
import { numericPairs } from "./analysis-math";
import type { NumericPairs } from "./numericPairs";
import { allRead, numberArg } from "./table-args";
import { flushedSubnormal } from "../subnormalFlush";
import { sumOfSquaredDifferences, sumOfSquareDifferences, sumOfSquareSums } from "./pair-sums-math";
import {
  combinations,
  combinationsWithRepetition,
  doubleFactorial,
  factorial,
  greatestCommonDivisor,
  leastCommonMultiple,
  multinomial,
  permutations,
  quotient,
  roundToEven,
  roundToMultiple,
  roundToOdd,
} from "./integer-math";
import {
  arcCosine,
  arcCotangent,
  cosecant,
  cotangent,
  hyperbolicCosecant,
  hyperbolicCotangent,
  hyperbolicSecant,
  inverseHyperbolicCotangent,
  secant,
  sine,
  cosine,
  tangent,
  hyperbolicCosine,
  hyperbolicSine,
  arcSine,
  arcTangentOfPoint,
  inverseHyperbolicCosine,
  inverseHyperbolicTangent,
  sqrtOfPiTimes,
  toDegrees,
  toRadians,
} from "./trigonometry-math";

const CATEGORY = "Mathematical";
const MAX_AGGREGATE_ARGS = 255;

type NumberRule = (...numbers: number[]) => number | SpreadsheetError;

/** An answer past the largest double is Excel's #NUM!, never Infinity (QUOTIENT(1E308,1E-308)). */
const finiteAnswer = (answer: number | SpreadsheetError): number | SpreadsheetError =>
  typeof answer === "number" && !Number.isFinite(answer) ? NUM_ERROR : answer;

/** A function of `arity` numbers: each argument read as a number, the first error answering. */
const ofNumbers =
  (arity: number, rule: NumberRule): FunctionHandler =>
  (args, context) => {
    const numbers = allRead(Array.from({ length: arity }, (_, index) => numberArg(args, context, index)));
    return isSpreadsheetErrorValue(numbers) ? numbers : finiteAnswer(rule(...numbers));
  };

const fixed = (name: string, arity: number, rule: NumberRule, description: string, example: string): FunctionDefinition => ({
  name,
  handler: ofNumbers(arity, rule),
  minArgs: arity,
  maxArgs: arity,
  description,
  examples: [example],
  category: CATEGORY,
});

type NumbersRule = (values: number[]) => number | SpreadsheetError;

const aggregate = (name: string, rule: NumbersRule, description: string, example: string, readsWholeNumbers = false): FunctionDefinition => ({
  name,
  handler: (readsWholeNumbers ? overWholeNumbers : overNumbers)((values) => finiteAnswer(rule(values))),
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description,
  examples: [example],
  category: CATEGORY,
});

/** An array argument's values in order: a range's cells (a blank as ""), a table, or one value. */
const arrayValues = (args: string[], context: FunctionContext, index: number): CellValue[] => {
  const arg = requiredArg(context, args, index);
  return (context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]]).flat();
};

/** An array argument as its kept places: a range reaching past the sheet read sparsely, else every
 *  value at its own place. */
const arrayCells = (args: string[], context: FunctionContext, index: number): SparseCells => {
  const arg = requiredArg(context, args, index);
  const sparse = isSoleReference(arg) ? context.getSparseRangeValues?.(arg) : null;
  return sparse ?? denseCells(arrayValues(args, context, index));
};

/** Two arrays paired by position: the first error in either is the answer, then arrays of different
 *  sizes are #N/A, else the numeric pairs. A place the first array does not keep is blank, no pair. */
const pairedArrays =
  (rule: (pairs: NumericPairs) => number): FunctionHandler =>
  (args, context) => {
    const [first, second] = [arrayCells(args, context, 0), arrayCells(args, context, 1)];
    const firstError = firstErrorOf([first, second]);
    if (firstError !== undefined) return firstError;
    if (first.size !== second.size) return NA_ERROR;
    const pairs = numericPairs(...keptPairs(first, second));
    return "ys" in pairs ? finiteAnswer(rule(pairs)) : pairs;
  };

const overPairs = (name: string, rule: (pairs: NumericPairs) => number, description: string): FunctionDefinition => ({
  name,
  handler: pairedArrays(rule),
  minArgs: 2,
  maxArgs: 2,
  description,
  examples: [`${name}(A1:A5, B1:B5)`],
  category: CATEGORY,
});

// Excel's PRODUCT of no numbers at all is 0, not the empty product 1. Each multiply flushes a subnormal
// result, as `*` does, but a lone number is kept: the fold starts from the first one.
const product = (values: number[]): number => (values.length === 0 ? 0 : values.reduce((so, value) => flushedSubnormal(so * value)));
const sumOfSquares = (values: number[]): number => values.reduce((so, value) => so + value * value, 0);

[
  aggregate("PRODUCT", product, "Multiplies all the numbers in its arguments", "PRODUCT(A1:A10)"),
  aggregate("SUMSQ", sumOfSquares, "Returns the sum of the squares of the numbers", "SUMSQ(A1:A10)"),
  overPairs("SUMX2MY2", sumOfSquareDifferences, "Returns the sum of the differences of the squares of paired values"),
  overPairs("SUMX2PY2", sumOfSquareSums, "Returns the sum of the sums of the squares of paired values"),
  overPairs("SUMXMY2", sumOfSquaredDifferences, "Returns the sum of the squares of the differences of paired values"),
  aggregate("GCD", greatestCommonDivisor, "Returns the greatest common divisor of whole numbers", "GCD(24, 36)", true),
  aggregate("LCM", leastCommonMultiple, "Returns the least common multiple of whole numbers", "LCM(4, 6)", true),
  fixed("QUOTIENT", 2, quotient, "Returns the integer part of a division", "QUOTIENT(7, 2)"),
  fixed("MROUND", 2, roundToMultiple, "Rounds a number to the nearest multiple", "MROUND(17, 5)"),
  fixed("EVEN", 1, roundToEven, "Rounds a number away from zero to the nearest even integer", "EVEN(3.2)"),
  fixed("ODD", 1, roundToOdd, "Rounds a number away from zero to the nearest odd integer", "ODD(2.5)"),
  fixed("FACT", 1, factorial, "Returns the factorial of a number", "FACT(5)"),
  fixed("FACTDOUBLE", 1, doubleFactorial, "Returns the double factorial of a number", "FACTDOUBLE(7)"),
  fixed("COMBIN", 2, combinations, "Returns the number of combinations of k items out of n", "COMBIN(10, 3)"),
  fixed("COMBINA", 2, combinationsWithRepetition, "Returns the number of combinations of k items out of n, repetition allowed", "COMBINA(4, 3)"),
  aggregate(
    "MULTINOMIAL",
    multinomial,
    "Returns the factorial of the sum of the numbers divided by the product of their factorials",
    "MULTINOMIAL(2, 3, 4)",
    true,
  ),
  fixed("PERMUT", 2, permutations, "Returns the number of ordered arrangements of k items out of n", "PERMUT(10, 3)"),
  fixed("SIN", 1, sine, "Returns the sine of an angle in radians", "SIN(PI()/6)"),
  fixed("COS", 1, cosine, "Returns the cosine of an angle in radians", "COS(0)"),
  fixed("TAN", 1, tangent, "Returns the tangent of an angle in radians", "TAN(PI()/4)"),
  fixed("ASIN", 1, arcSine, "Returns the arcsine, in radians", "ASIN(0.5)"),
  fixed("ACOS", 1, arcCosine, "Returns the arccosine, in radians", "ACOS(0.5)"),
  fixed("ATAN", 1, Math.atan, "Returns the arctangent, in radians", "ATAN(1)"),
  fixed("ATAN2", 2, arcTangentOfPoint, "Returns the angle of the point (x, y), in radians", "ATAN2(1, 1)"),
  fixed("SINH", 1, hyperbolicSine, "Returns the hyperbolic sine", "SINH(1)"),
  fixed("COSH", 1, hyperbolicCosine, "Returns the hyperbolic cosine", "COSH(1)"),
  fixed("TANH", 1, Math.tanh, "Returns the hyperbolic tangent", "TANH(1)"),
  fixed("ASINH", 1, Math.asinh, "Returns the inverse hyperbolic sine", "ASINH(1)"),
  fixed("ACOSH", 1, inverseHyperbolicCosine, "Returns the inverse hyperbolic cosine", "ACOSH(2)"),
  fixed("ATANH", 1, inverseHyperbolicTangent, "Returns the inverse hyperbolic tangent", "ATANH(0.5)"),
  fixed("RADIANS", 1, toRadians, "Converts degrees to radians", "RADIANS(180)"),
  fixed("DEGREES", 1, toDegrees, "Converts radians to degrees", "DEGREES(PI())"),
  fixed("SQRTPI", 1, sqrtOfPiTimes, "Returns the square root of a number times pi", "SQRTPI(2)"),
  fixed("COT", 1, cotangent, "Returns the cotangent of an angle in radians", "COT(30)"),
  fixed("CSC", 1, cosecant, "Returns the cosecant of an angle in radians", "CSC(15)"),
  fixed("SEC", 1, secant, "Returns the secant of an angle in radians", "SEC(45)"),
  fixed("COTH", 1, hyperbolicCotangent, "Returns the hyperbolic cotangent", "COTH(2)"),
  fixed("CSCH", 1, hyperbolicCosecant, "Returns the hyperbolic cosecant", "CSCH(1.5)"),
  fixed("SECH", 1, hyperbolicSecant, "Returns the hyperbolic secant", "SECH(45)"),
  fixed("ACOT", 1, arcCotangent, "Returns the arccotangent, in radians from 0 to pi", "ACOT(2)"),
  fixed("ACOTH", 1, inverseHyperbolicCotangent, "Returns the inverse hyperbolic cotangent", "ACOTH(6)"),
].forEach((definition) => functionRegistry.register(definition));
