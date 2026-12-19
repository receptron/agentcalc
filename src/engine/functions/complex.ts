/**
 * COMPLEX and the IM* functions. The arithmetic and the text form live in complex-math.ts; this file
 * reads the arguments: a complex number as text (complexText.ts), a number as a real one, a logical
 * value #VALUE!, empty text or a blank cell 0, and text Excel does not read as a complex number #NUM!.
 */

import { cellsOf } from "../cellArray";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import {
  add,
  argument,
  conjugate,
  cos,
  cosh,
  cot,
  coth,
  csc,
  csch,
  divide,
  exp,
  finiteOrNull,
  isZero,
  log,
  modulus,
  multiply,
  power,
  sec,
  sech,
  sin,
  sinh,
  squareRoot,
  subtract,
  tan,
  tanh,
  writeComplex,
  type ReadComplex,
  type Suffix,
} from "./complex-math";
import type { Complex } from "./complexNumber";
import { argumentValue, isLeftOut, strictNumber, type Read } from "./engineeringArguments";
import { parseComplex, type PartReader } from "./complexText";
import { numberFromText } from "../numericCoercion";

const ZERO: ReadComplex = { value: { re: 0, im: 0 }, suffix: null };

/** A part of a complex number's text read as VALUE reads text. */
const partReader =
  (context: FunctionContext): PartReader =>
  (text) =>
    numberFromText(text, context);

/** A value read as a complex number; a blank cell is 0. */
function complexOfValue(value: FormulaValue | CellValue, readNumber: PartReader): Read<ReadComplex> {
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "number") return Number.isFinite(value) ? { value: { re: value, im: 0 }, suffix: null } : NUM_ERROR;
  if (value === "" || value === null) return ZERO;
  if (typeof value !== "string") return VALUE_ERROR;
  return parseComplex(value, readNumber) ?? NUM_ERROR;
}

/** An argument read as a complex number; a table where one value belongs is #VALUE!. */
const complexArgument = (arg: string, context: FunctionContext): Read<ReadComplex> => complexOfValue(argumentValue(arg, context), partReader(context));

/** The suffix the answer is written with: the inputs', `i` when none has one, `mixed` when they mix. */
function commonSuffix(reads: readonly ReadComplex[], mixed: SpreadsheetError): Read<Suffix> {
  const suffixes = new Set(reads.map((read) => read.suffix).filter((suffix): suffix is Suffix => suffix !== null));
  if (suffixes.size > 1) return mixed;
  return suffixes.has("j") ? "j" : "i";
}

/** An answer written as text, or `undefinedAnswer` where it is not defined or overflowed. */
const written = (value: Complex | null, suffix: Suffix, undefinedAnswer: SpreadsheetError = NUM_ERROR): string | SpreadsheetError => {
  const answer = finiteOrNull(value);
  return answer === null ? undefinedAnswer : writeComplex(answer, suffix);
};

/** The first `count` arguments, each read as a complex number, or the first error among them. */
function complexArguments(args: string[], context: FunctionContext, count: number): Read<ReadComplex[]> {
  const reads = Array.from({ length: count }, (_, index) => complexArgument(requiredArg(context, args, index), context));
  return reads.find(isSpreadsheetErrorValue) ?? reads.filter((read): read is ReadComplex => !isSpreadsheetErrorValue(read));
}

/** A function of complex arguments answering a complex number; IMSUB and IMDIV given both suffixes are #NUM!. */
const complexHandler =
  (count: number, rule: (values: Complex[]) => Complex | null): FunctionHandler =>
  (args, context) => {
    const reads = complexArguments(args, context, count);
    if (isSpreadsheetErrorValue(reads)) return reads;
    const suffix = commonSuffix(reads, NUM_ERROR);
    return isSpreadsheetErrorValue(suffix) ? suffix : written(rule(reads.map((read) => read.value)), suffix);
  };

const ORIGIN: Complex = { re: 0, im: 0 };
const unary = (rule: (z: Complex) => Complex | null): FunctionHandler => complexHandler(1, ([z = ORIGIN]) => rule(z));
const binary = (rule: (a: Complex, b: Complex) => Complex | null): FunctionHandler => complexHandler(2, ([a = ORIGIN, b = ORIGIN]) => rule(a, b));

/** A function of one complex argument answering a number. */
const realHandler =
  (rule: (z: Complex) => number | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const read = complexArgument(requiredArg(context, args, 0), context);
    return isSpreadsheetErrorValue(read) ? read : rule(read.value);
  };

/** ln z / ln base, for IMLOG, IMLOG10 and IMLOG2. */
const logInBase =
  (base: number) =>
  (z: Complex): Complex | null => {
    const natural = log(z);
    return natural === null ? null : { re: natural.re / Math.log(base), im: natural.im / Math.log(base) };
  };

/** IMLOG's base: a positive real number other than 1, whose logarithm is 0 (#DIV/0!, as LOG's base 1 is). */
function logBase(arg: string, context: FunctionContext): Read<number> {
  const base = strictNumber(arg, context);
  if (isSpreadsheetErrorValue(base)) return base;
  if (base <= 0) return NUM_ERROR;
  return base === 1 ? DIV_ZERO_ERROR : base;
}

/** IMLOG(value, base), from Google Sheets: ln value / ln base, written with the value's suffix. */
const imlogHandler: FunctionHandler = (args, context) => {
  const read = complexArgument(requiredArg(context, args, 0), context);
  if (isSpreadsheetErrorValue(read)) return read;
  const base = logBase(requiredArg(context, args, 1), context);
  if (isSpreadsheetErrorValue(base)) return base;
  return written(logInBase(base)(read.value), read.suffix ?? "i");
};

const impowerHandler: FunctionHandler = (args, context) => {
  const read = complexArgument(requiredArg(context, args, 0), context);
  if (isSpreadsheetErrorValue(read)) return read;
  const n = strictNumber(requiredArg(context, args, 1), context);
  if (isSpreadsheetErrorValue(n)) return n;
  return written(power(read.value, n), read.suffix ?? "i");
};

/** Every complex number IMSUM or IMPRODUCT is given: each cell of a range (a blank cell 0, as Excel
 *  reads it: IMPRODUCT over one is 0), each value of an array (empty text skipped, as before: no
 *  recorded answer says otherwise), or one value. */
function everyComplex(args: string[], context: FunctionContext): Read<ReadComplex[]> {
  const readNumber = partReader(context);
  const reads = args.flatMap((arg) => {
    if (isSoleReference(arg) && context.getRangeGrid) {
      return context
        .getRangeGrid(arg)
        .flat()
        .map((cell) => complexOfValue(cell, readNumber));
    }
    const value = context.evaluateValue ? context.evaluateValue(arg) : context.evaluateFormula(arg);
    if (!Array.isArray(value)) return [complexOfValue(context.isBlankReference?.(arg) === true ? "" : value, readNumber)];
    return cellsOf(value)
      .filter((cell) => cell !== "" && cell !== null)
      .map((cell) => complexOfValue(cell, readNumber));
  });
  return reads.find(isSpreadsheetErrorValue) ?? reads.filter((read): read is ReadComplex => !isSpreadsheetErrorValue(read));
}

/** IMSUM / IMPRODUCT: every number given, combined in turn from `start`; both suffixes given are
 *  #VALUE!, and an answer that overflows is `overflow`. */
const foldHandler =
  (start: Complex, combine: (a: Complex, b: Complex) => Complex, overflow: SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const reads = everyComplex(args, context);
    if (isSpreadsheetErrorValue(reads)) return reads;
    const suffix = commonSuffix(reads, VALUE_ERROR);
    if (isSpreadsheetErrorValue(suffix)) return suffix;
    return written(reads.map((read) => read.value).reduce(combine, start), suffix, overflow);
  };

/** COMPLEX's suffix: `i` or `j` in lower case; left out or empty, `i`; anything else #VALUE!. */
function suffixArgument(arg: string | undefined, context: FunctionContext): Read<Suffix> {
  if (isLeftOut(arg)) return "i";
  const value = argumentValue(arg, context);
  if (isSpreadsheetErrorValue(value)) return value;
  if (value === "") return "i";
  return value === "i" || value === "j" ? value : VALUE_ERROR;
}

const complexOfPartsHandler: FunctionHandler = (args, context) => {
  const re = strictNumber(requiredArg(context, args, 0), context);
  if (isSpreadsheetErrorValue(re)) return re;
  const im = strictNumber(requiredArg(context, args, 1), context);
  if (isSpreadsheetErrorValue(im)) return im;
  const suffix = suffixArgument(args[2], context);
  return isSpreadsheetErrorValue(suffix) ? suffix : written({ re, im }, suffix);
};

const describe = (name: string, description: string, example: string, handler: FunctionHandler, args: ArgumentCount): FunctionDefinition => ({
  name,
  handler,
  minArgs: args[0],
  maxArgs: args[1],
  description,
  examples: [example],
});

type ArgumentCount = readonly [number, number];
const ONE_ARGUMENT: ArgumentCount = [1, 1];
const TWO_ARGUMENTS: ArgumentCount = [2, 2];
// IMSUM and IMPRODUCT take up to 255 numbers, as Excel's argument limit allows.
const MANY_ARGUMENTS: ArgumentCount = [1, 255];
const COMPLEX_ARGUMENTS: ArgumentCount = [2, 3];
const ONE: Complex = { re: 1, im: 0 };

const DEFINITIONS: FunctionDefinition[] = [
  describe("COMPLEX", "Builds a complex number from its real and imaginary parts", 'COMPLEX(3, 4, "j")', complexOfPartsHandler, COMPLEX_ARGUMENTS),
  describe(
    "IMREAL",
    "Returns the real part of a complex number",
    'IMREAL("6-9i")',
    realHandler((z) => z.re),
    ONE_ARGUMENT,
  ),
  describe(
    "IMAGINARY",
    "Returns the imaginary part of a complex number",
    'IMAGINARY("3+4i")',
    realHandler((z) => z.im),
    ONE_ARGUMENT,
  ),
  describe("IMABS", "Returns the absolute value of a complex number", 'IMABS("5+12i")', realHandler(modulus), ONE_ARGUMENT),
  describe(
    "IMARGUMENT",
    "Returns the angle of a complex number in radians",
    'IMARGUMENT("3+4i")',
    realHandler((z) => (isZero(z) ? DIV_ZERO_ERROR : argument(z))),
    ONE_ARGUMENT,
  ),
  describe("IMCONJUGATE", "Returns the complex conjugate", 'IMCONJUGATE("3+4i")', unary(conjugate), ONE_ARGUMENT),
  describe("IMSUM", "Returns the sum of complex numbers", 'IMSUM("3+4i", "5-3i")', foldHandler(ORIGIN, add, NUM_ERROR), MANY_ARGUMENTS),
  describe("IMPRODUCT", "Returns the product of complex numbers", 'IMPRODUCT("3+4i", "5-3i")', foldHandler(ONE, multiply, VALUE_ERROR), MANY_ARGUMENTS),
  describe("IMSUB", "Returns the difference of two complex numbers", 'IMSUB("13+4i", "5+3i")', binary(subtract), TWO_ARGUMENTS),
  describe("IMDIV", "Returns the quotient of two complex numbers", 'IMDIV("-238+240i", "10+24i")', binary(divide), TWO_ARGUMENTS),
  describe("IMPOWER", "Returns a complex number raised to a power", 'IMPOWER("2+3i", 3)', impowerHandler, TWO_ARGUMENTS),
  describe("IMSQRT", "Returns the square root of a complex number", 'IMSQRT("1+i")', unary(squareRoot), ONE_ARGUMENT),
  describe("IMEXP", "Returns e raised to a complex number", 'IMEXP("1+i")', unary(exp), ONE_ARGUMENT),
  describe("IMLN", "Returns the natural logarithm of a complex number", 'IMLN("3+4i")', unary(log), ONE_ARGUMENT),
  describe("IMLOG", "Returns the logarithm of a complex number in a given base", 'IMLOG("1+i", 3.5)', imlogHandler, TWO_ARGUMENTS),
  describe("IMLOG10", "Returns the base-10 logarithm of a complex number", 'IMLOG10("3+4i")', unary(logInBase(10)), ONE_ARGUMENT),
  describe("IMLOG2", "Returns the base-2 logarithm of a complex number", 'IMLOG2("3+4i")', unary(logInBase(2)), ONE_ARGUMENT),
  describe("IMSIN", "Returns the sine of a complex number", 'IMSIN("4+3i")', unary(sin), ONE_ARGUMENT),
  describe("IMCOS", "Returns the cosine of a complex number", 'IMCOS("1+i")', unary(cos), ONE_ARGUMENT),
  describe("IMTAN", "Returns the tangent of a complex number", 'IMTAN("4+3i")', unary(tan), ONE_ARGUMENT),
  describe("IMCOT", "Returns the cotangent of a complex number", 'IMCOT("4+3i")', unary(cot), ONE_ARGUMENT),
  describe("IMSEC", "Returns the secant of a complex number", 'IMSEC("4+3i")', unary(sec), ONE_ARGUMENT),
  describe("IMCSC", "Returns the cosecant of a complex number", 'IMCSC("4+3i")', unary(csc), ONE_ARGUMENT),
  describe("IMSINH", "Returns the hyperbolic sine of a complex number", 'IMSINH("4+3i")', unary(sinh), ONE_ARGUMENT),
  describe("IMCOSH", "Returns the hyperbolic cosine of a complex number", 'IMCOSH("4+3i")', unary(cosh), ONE_ARGUMENT),
  describe("IMTANH", "Returns the hyperbolic tangent of a complex number", 'IMTANH("3+2i")', unary(tanh), ONE_ARGUMENT),
  describe("IMCOTH", "Returns the hyperbolic cotangent of a complex number", 'IMCOTH("3+2i")', unary(coth), ONE_ARGUMENT),
  describe("IMSECH", "Returns the hyperbolic secant of a complex number", 'IMSECH("4+3i")', unary(sech), ONE_ARGUMENT),
  describe("IMCSCH", "Returns the hyperbolic cosecant of a complex number", 'IMCSCH("4+3i")', unary(csch), ONE_ARGUMENT),
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering" }));
