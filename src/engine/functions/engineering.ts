/**
 * Engineering functions: BIN2DEC … OCT2HEX, BITAND … BITRSHIFT, DELTA, GESTEP, ERF, ERFC,
 * ERF.PRECISE and ERFC.PRECISE.
 */

import { functionRegistry, requiredArg, toString, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { argumentValue, decimalNumber, isLeftOut, ordinaryNumber, secondFailureFirst, strictNumber, type Read } from "./engineeringArguments";
import {
  BINARY,
  bitwise,
  delta,
  erf,
  erfBetween,
  erfc,
  gestep,
  HEXADECIMAL,
  OCTAL,
  placesWidth,
  readInRadix,
  shiftedLeft,
  writeInRadix,
  type BitOperation,
  type Radix,
} from "./engineering-math";

/** Digits in a radix, read as text: a number as its text, a logical value #VALUE!. */
function digitsText(arg: string, context: FunctionContext): Read<string> {
  const value = argumentValue(arg, context);
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "boolean" || Array.isArray(value)) return VALUE_ERROR;
  return toString(value);
}

/** The width `places` asks for, checked on its own before the number is read; null when it is left out. */
function placesArgument(arg: string | undefined, context: FunctionContext): Read<number | null> {
  if (isLeftOut(arg)) return null;
  const places = strictNumber(arg, context);
  return isSpreadsheetErrorValue(places) ? places : placesWidth(places);
}

const firstError = (values: readonly Read<number>[]): SpreadsheetError | undefined => values.find(isSpreadsheetErrorValue);

/** X2DEC: the digits' value. */
const toDecimalHandler =
  (radix: Radix): FunctionHandler =>
  (args, context) => {
    const text = digitsText(requiredArg(context, args, 0), context);
    return isSpreadsheetErrorValue(text) ? text : readInRadix(text, radix);
  };

/** X2Y: the digits' value written in another radix. */
const betweenRadixesHandler =
  (from: Radix, to: Radix): FunctionHandler =>
  (args, context) => {
    const text = digitsText(requiredArg(context, args, 0), context);
    const value = isSpreadsheetErrorValue(text) ? text : readInRadix(text, from);
    const read = secondFailureFirst(value, placesArgument(args[1], context));
    return isSpreadsheetErrorValue(read) ? read : writeInRadix(read[0], to, read[1]);
  };

/** DEC2X: a number, truncated, written in a radix. */
const fromDecimalHandler =
  (to: Radix): FunctionHandler =>
  (args, context) => {
    const read = secondFailureFirst(decimalNumber(requiredArg(context, args, 0), context), placesArgument(args[1], context));
    return isSpreadsheetErrorValue(read) ? read : writeInRadix(Math.trunc(read[0]), to, read[1]);
  };

type NumberReader = (arg: string, context: FunctionContext) => Read<number>;

/** A function of `count` numbers (an optional last one defaulting to 0 when left out), each read by `read`. */
const numbersHandler =
  (count: number, rule: (values: number[]) => Read<number>, read: NumberReader = strictNumber): FunctionHandler =>
  (args, context) => {
    const values = Array.from({ length: count }, (_, index) => read(args[index] ?? "", context));
    const error = firstError(values);
    if (error !== undefined) return error;
    return rule(values.filter((value): value is number => typeof value === "number"));
  };

/** DELTA reads its second argument first: `DELTA(1/0,"x")` is the text's #VALUE!, `DELTA("x",1/0)` #DIV/0!. */
const deltaHandler: FunctionHandler = (args, context) => {
  const second = strictNumber(args[1] ?? "", context);
  const read = secondFailureFirst(strictNumber(args[0] ?? "", context), second);
  return isSpreadsheetErrorValue(read) ? read : delta(...read);
};

/** GESTEP: the step's failure ahead of the number's, as DELTA. */
const gestepHandler: FunctionHandler = (args, context) => {
  const read = secondFailureFirst(strictNumber(args[0] ?? "", context), strictNumber(args[1] ?? "", context));
  return isSpreadsheetErrorValue(read) ? read : gestep(...read);
};

/** A BIT function of two numbers, read as Excel's built-in functions read them (a logical is 1 or 0). */
const bitsHandler = (rule: (first: number, second: number) => Read<number>): FunctionHandler =>
  numbersHandler(2, ([first = 0, second = 0]) => rule(first, second), ordinaryNumber);

const bitHandler = (operation: BitOperation): FunctionHandler => bitsHandler((left, right) => bitwise(operation, left, right));

const RADIXES: readonly (readonly [string, Radix])[] = [
  ["BIN", BINARY],
  ["OCT", OCTAL],
  ["HEX", HEXADECIMAL],
];

const conversionName = (from: string, to: string): string => `${from}2${to}`;

const decimalDefinitions = (): FunctionDefinition[] =>
  RADIXES.flatMap(([name, radix]) => [
    {
      name: conversionName(name, "DEC"),
      handler: toDecimalHandler(radix),
      minArgs: 1,
      maxArgs: 1,
      description: `Converts a ${name.toLowerCase()} number to decimal`,
    },
    {
      name: conversionName("DEC", name),
      handler: fromDecimalHandler(radix),
      minArgs: 1,
      maxArgs: 2,
      description: `Converts a decimal number to ${name.toLowerCase()}`,
    },
  ]);

const radixPairs = (): (readonly [string, Radix, string, Radix])[] =>
  RADIXES.flatMap(([fromName, from]) =>
    RADIXES.filter(([toName]) => toName !== fromName).map(([toName, to]): readonly [string, Radix, string, Radix] => [fromName, from, toName, to]),
  );

const betweenRadixDefinitions = (): FunctionDefinition[] =>
  radixPairs().map(([fromName, from, toName, to]) => ({
    name: conversionName(fromName, toName),
    handler: betweenRadixesHandler(from, to),
    minArgs: 1,
    maxArgs: 2,
    description: `Converts a ${fromName.toLowerCase()} number to ${toName.toLowerCase()}`,
  }));

const ERF_DEFINITIONS: FunctionDefinition[] = [
  {
    name: "ERF",
    handler: (args, context) => numbersHandler(2, ([lower = 0, upper = 0]) => (isLeftOut(args[1]) ? erf(lower) : erfBetween(lower, upper)))(args, context),
    minArgs: 1,
    maxArgs: 2,
    description: "Returns the error function between 0 and a bound, or between two bounds",
    examples: ["ERF(0.745)", "ERF(0, 1)"],
  },
  {
    name: "ERF.PRECISE",
    handler: numbersHandler(1, ([x = 0]) => erf(x)),
    minArgs: 1,
    maxArgs: 1,
    description: "Returns the error function",
    examples: ["ERF.PRECISE(1)"],
  },
  {
    name: "ERFC",
    handler: numbersHandler(1, ([x = 0]) => erfc(x)),
    minArgs: 1,
    maxArgs: 1,
    description: "Returns the complementary error function",
    examples: ["ERFC(1)"],
  },
  {
    name: "ERFC.PRECISE",
    handler: numbersHandler(1, ([x = 0]) => erfc(x)),
    minArgs: 1,
    maxArgs: 1,
    description: "Returns the complementary error function",
    examples: ["ERFC.PRECISE(1)"],
  },
];

const OTHER_DEFINITIONS: FunctionDefinition[] = [
  { name: "BITAND", handler: bitHandler("and"), minArgs: 2, maxArgs: 2, description: "Returns the bitwise AND of two numbers", examples: ["BITAND(13, 25)"] },
  { name: "BITOR", handler: bitHandler("or"), minArgs: 2, maxArgs: 2, description: "Returns the bitwise OR of two numbers", examples: ["BITOR(23, 10)"] },
  {
    name: "BITXOR",
    handler: bitHandler("xor"),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the bitwise exclusive OR of two numbers",
    examples: ["BITXOR(5, 3)"],
  },
  {
    name: "BITLSHIFT",
    handler: bitsHandler((value, shift) => shiftedLeft(value, shift)),
    minArgs: 2,
    maxArgs: 2,
    description: "Shifts a number's bits left (right for a negative shift)",
    examples: ["BITLSHIFT(4, 2)"],
  },
  {
    name: "BITRSHIFT",
    handler: bitsHandler((value, shift) => shiftedLeft(value, -shift)),
    minArgs: 2,
    maxArgs: 2,
    description: "Shifts a number's bits right (left for a negative shift)",
    examples: ["BITRSHIFT(13, 2)"],
  },
  {
    name: "DELTA",
    handler: deltaHandler,
    minArgs: 1,
    maxArgs: 2,
    description: "Returns 1 when two numbers are equal, else 0",
    examples: ["DELTA(5, 5)"],
  },
  {
    name: "GESTEP",
    handler: gestepHandler,
    minArgs: 1,
    maxArgs: 2,
    description: "Returns 1 when a number is at least a step, else 0",
    examples: ["GESTEP(5, 4)"],
  },
];

[decimalDefinitions(), betweenRadixDefinitions(), ERF_DEFINITIONS, OTHER_DEFINITIONS]
  .flat()
  .forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering" }));
