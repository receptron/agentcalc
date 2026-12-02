/**
 * Engineering functions: BIN2DEC … OCT2HEX, BITAND … BITRSHIFT, DELTA, GESTEP, ERF, ERFC,
 * ERF.PRECISE and ERFC.PRECISE.
 */

import { functionRegistry, requiredArg, toString, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { toScalarNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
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
  readInRadix,
  shiftedLeft,
  writeInRadix,
  type BitOperation,
  type Radix,
} from "./engineering-math";

type Read<T> = T | SpreadsheetError;

const isLeftOut = (arg: string | undefined): arg is undefined => arg === undefined || arg.trim() === "";

/** An argument's value; a blank cell is empty text. */
function argumentValue(arg: string, context: FunctionContext): FormulaValue {
  return context.isBlankReference?.(arg) === true ? "" : context.evaluateFormula(arg);
}

/** A number as these functions read one: a logical value is #VALUE!, as in Excel's engineering
 *  functions; text that reads as a number is that number; empty is 0. */
function strictNumber(arg: string, context: FunctionContext): Read<number> {
  if (isLeftOut(arg)) return 0;
  const value = argumentValue(arg, context);
  if (typeof value === "boolean" || Array.isArray(value)) return VALUE_ERROR;
  if (value === "") return 0;
  return toScalarNumber(value);
}

/** Digits in a radix, read as text: a number as its text, a logical value #VALUE!. */
function digitsText(arg: string, context: FunctionContext): Read<string> {
  const value = argumentValue(arg, context);
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "boolean" || Array.isArray(value)) return VALUE_ERROR;
  return toString(value);
}

/** `places`, or null when it is left out. */
const placesArgument = (arg: string | undefined, context: FunctionContext): Read<number | null> => (isLeftOut(arg) ? null : strictNumber(arg, context));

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
    const places = placesArgument(args[1], context);
    const value = isSpreadsheetErrorValue(text) ? text : readInRadix(text, from);
    if (isSpreadsheetErrorValue(value)) return value;
    return isSpreadsheetErrorValue(places) ? places : writeInRadix(value, to, places);
  };

/** DEC2X: a number, truncated, written in a radix. */
const fromDecimalHandler =
  (to: Radix): FunctionHandler =>
  (args, context) => {
    const value = strictNumber(requiredArg(context, args, 0), context);
    const places = placesArgument(args[1], context);
    if (isSpreadsheetErrorValue(value)) return value;
    return isSpreadsheetErrorValue(places) ? places : writeInRadix(Math.trunc(value), to, places);
  };

/** A function of `count` numbers (an optional last one defaulting to 0 when left out). */
const numbersHandler =
  (count: number, rule: (values: number[]) => Read<number>): FunctionHandler =>
  (args, context) => {
    const values = Array.from({ length: count }, (_, index) => strictNumber(args[index] ?? "", context));
    const error = firstError(values);
    if (error !== undefined) return error;
    return rule(values.filter((value): value is number => typeof value === "number"));
  };

const bitHandler = (operation: BitOperation): FunctionHandler => numbersHandler(2, ([left = 0, right = 0]) => bitwise(operation, left, right));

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
    handler: numbersHandler(2, ([value = 0, shift = 0]) => shiftedLeft(value, shift)),
    minArgs: 2,
    maxArgs: 2,
    description: "Shifts a number's bits left (right for a negative shift)",
    examples: ["BITLSHIFT(4, 2)"],
  },
  {
    name: "BITRSHIFT",
    handler: numbersHandler(2, ([value = 0, shift = 0]) => shiftedLeft(value, -shift)),
    minArgs: 2,
    maxArgs: 2,
    description: "Shifts a number's bits right (left for a negative shift)",
    examples: ["BITRSHIFT(13, 2)"],
  },
  {
    name: "DELTA",
    handler: numbersHandler(2, ([first = 0, second = 0]) => delta(first, second)),
    minArgs: 1,
    maxArgs: 2,
    description: "Returns 1 when two numbers are equal, else 0",
    examples: ["DELTA(5, 5)"],
  },
  {
    name: "GESTEP",
    handler: numbersHandler(2, ([value = 0, step = 0]) => gestep(value, step)),
    minArgs: 1,
    maxArgs: 2,
    description: "Returns 1 when a number is at least a step, else 0",
    examples: ["GESTEP(5, 4)"],
  },
];

[decimalDefinitions(), betweenRadixDefinitions(), ERF_DEFINITIONS, OTHER_DEFINITIONS]
  .flat()
  .forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering" }));
