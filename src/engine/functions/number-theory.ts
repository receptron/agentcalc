/**
 * ISPRIME, FACTORINT, PRIMES, NEXTPRIME, TOTIENT, MODPOW, MODINV and RATIONAL: number theory on exact
 * integers, as sympy and Python answer it. Not Excel or Google Sheets functions. The rules live in
 * number-theory-math.ts, rational-math.ts and exact-integer.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { CALC_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { readWhole, wholeAnswer } from "./exact-integer";
import { factorInteger, isPrime, modularInverse, modularPower, nextPrime, primesBetween, totient } from "./number-theory-math";
import { exactFraction, fractionText, limitDenominator } from "./rational-math";
import { isLeftOut, numberArg, valueOrError } from "./table-args";

const CATEGORY = "Mathematical";
const MAX_DENOMINATOR_AT = 1;
const PART_AT = 2;
// Python's default bound for limit_denominator.
const DEFAULT_MAX_DENOMINATOR = 1_000_000n;
// PRIMES tests each number of its range: this many at most.
const MOST_PRIMES_SPAN = 100_000n;

/** An argument as an exact integer: a blank cell is 0, as Excel reads it, where empty text is #VALUE!. */
const wholeArg = (arg: string, context: FunctionContext): bigint | SpreadsheetError =>
  context.isBlankReference?.(arg) === true ? 0n : readWhole(valueOrError(arg, context));

/** The first `count` arguments as exact integers, or the first error among them. */
function wholeArgs(args: string[], context: FunctionContext, count: number): bigint[] | SpreadsheetError {
  const values = args.slice(0, count).map((arg) => wholeArg(arg, context));
  const failed = values.find(isSpreadsheetErrorValue);
  return failed ?? values.filter((value): value is bigint => typeof value === "bigint");
}

/** A handler over `count` integers: `rule` answers a value, or null where there is none (#NUM!). */
export const wholeHandler =
  (count: number, rule: (values: bigint[]) => CellValue | CellArray | null): FunctionHandler =>
  (args, context) => {
    const values = wholeArgs(args, context, count);
    return isSpreadsheetErrorValue(values) ? values : (rule(values) ?? NUM_ERROR);
  };

const answerOrNull = (whole: bigint | null): number | string | null => (whole === null ? null : wholeAnswer(whole));

/** FACTORINT's table: a row of prime and exponent per prime; #CALC! for 1, which has none. */
function factorTable(n: bigint): CellArray | SpreadsheetError | null {
  if (n < 1n) return null;
  const pairs = factorInteger(n);
  if (pairs === null) return null;
  return pairs.length === 0 ? CALC_ERROR : pairs.map(([prime, exponent]) => [wholeAnswer(prime), exponent]);
}

/** PRIMES' column, both ends included; #CALC! when the range holds none, #NUM! past the span it tests. */
function primesColumn(lower: bigint, upper: bigint): CellArray | SpreadsheetError | null {
  if (upper - lower >= MOST_PRIMES_SPAN) return null;
  const primes = primesBetween(lower < 2n ? 2n : lower, upper);
  return primes.length === 0 ? CALC_ERROR : primes.map((prime) => [wholeAnswer(prime)]);
}

const RATIONAL_PARTS = ["text", "numerator", "denominator"] as const;
type RationalPart = (typeof RATIONAL_PARTS)[number];
const isRationalPart = (text: string): text is RationalPart => RATIONAL_PARTS.some((part) => part === text);

/** RATIONAL's part: "text" when left out; another word #VALUE!. */
function partArg(args: string[], context: FunctionContext): RationalPart | SpreadsheetError {
  if (isLeftOut(args, PART_AT)) return "text";
  const value = valueOrError(args[PART_AT] ?? "", context);
  if (isSpreadsheetErrorValue(value)) return value;
  const part = typeof value === "string" ? value.toLowerCase() : "";
  return isRationalPart(part) ? part : VALUE_ERROR;
}

/** RATIONAL's bound: 1,000,000 when left out, #NUM! below 1. */
function maxDenominatorArg(args: string[], context: FunctionContext): bigint | SpreadsheetError {
  if (isLeftOut(args, MAX_DENOMINATOR_AT)) return DEFAULT_MAX_DENOMINATOR;
  const bound = wholeArg(args[MAX_DENOMINATOR_AT] ?? "", context);
  return isSpreadsheetErrorValue(bound) || bound >= 1n ? bound : NUM_ERROR;
}

// RATIONAL(x, [max_denominator], [part])
const rationalHandler: FunctionHandler = (args, context) => {
  const x = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(x)) return x;
  const bound = maxDenominatorArg(args, context);
  if (isSpreadsheetErrorValue(bound)) return bound;
  const part = partArg(args, context);
  if (isSpreadsheetErrorValue(part)) return part;
  const fraction = limitDenominator(exactFraction(x), bound);
  if (part === "text") return fractionText(fraction);
  return wholeAnswer(part === "numerator" ? fraction.numerator : fraction.denominator);
};

export interface NumberTheoryFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
  spills?: boolean;
}

const NUMBER_THEORY_FUNCTIONS: NumberTheoryFunction[] = [
  {
    name: "ISPRIME",
    handler: wholeHandler(1, ([n = 0n]) => (n < 0n ? null : isPrime(n))),
    minArgs: 1,
    maxArgs: 1,
    description: "Whether n is prime, as sympy.isprime (FALSE below 2); n a whole number, or digit text up to 2^64 (not an Excel function)",
    examples: ["ISPRIME(97)", 'ISPRIME("18446744073709551557")'],
  },
  {
    name: "FACTORINT",
    handler: wholeHandler(1, ([n = 0n]) => factorTable(n)),
    minArgs: 1,
    maxArgs: 1,
    description: "The prime factorisation of n ≥ 1 as sympy.factorint: a row of prime and exponent per prime, ascending; spills (not an Excel function)",
    examples: ["FACTORINT(360)"],
    spills: true,
  },
  {
    name: "PRIMES",
    handler: wholeHandler(2, ([lower = 0n, upper = 0n]) => primesColumn(lower, upper)),
    minArgs: 2,
    maxArgs: 2,
    description: "The primes from lower to upper, both included, in a column, as sympy.primerange(lower, upper + 1); spills (not an Excel function)",
    examples: ["PRIMES(1, 100)"],
    spills: true,
  },
  {
    name: "NEXTPRIME",
    handler: wholeHandler(1, ([n = 0n]) => wholeAnswer(nextPrime(n))),
    minArgs: 1,
    maxArgs: 1,
    description: "The least prime greater than n, as sympy.nextprime (not an Excel function)",
    examples: ["NEXTPRIME(100)"],
  },
  {
    name: "TOTIENT",
    handler: wholeHandler(1, ([n = 0n]) => (n < 1n ? null : answerOrNull(totient(n)))),
    minArgs: 1,
    maxArgs: 1,
    description: "Euler's totient φ(n), the count of 1 to n coprime to n, for n ≥ 1, as sympy.totient (not an Excel function)",
    examples: ["TOTIENT(36)"],
  },
  {
    name: "MODPOW",
    handler: wholeHandler(3, ([base = 0n, exponent = 0n, modulus = 0n]) => (modulus < 1n ? null : answerOrNull(modularPower(base, exponent, modulus)))),
    minArgs: 3,
    maxArgs: 3,
    description:
      "base^exponent mod modulus, exactly, as Python's pow(base, exponent, modulus); a negative exponent raises the modular inverse (not an Excel function)",
    examples: ["MODPOW(4, 13, 497)"],
  },
  {
    name: "MODINV",
    handler: wholeHandler(2, ([a = 0n, modulus = 0n]) => (modulus < 1n ? null : answerOrNull(modularInverse(a, modulus)))),
    minArgs: 2,
    maxArgs: 2,
    description:
      "The x in 0 to modulus − 1 with a·x ≡ 1 (mod modulus), as Python's pow(a, -1, modulus); #NUM! when a and modulus share a factor (not an Excel function)",
    examples: ["MODINV(3, 11)"],
  },
  {
    name: "RATIONAL",
    handler: rationalHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'The fraction nearest x with a denominator at most max_denominator (1,000,000 by default), as Python\'s Fraction(x).limit_denominator: part "text" (the default, "355/113"), "numerator" or "denominator" (not an Excel function)',
    examples: ["RATIONAL(PI(), 1000)", 'RATIONAL(0.75, , "numerator")'],
  },
];

NUMBER_THEORY_FUNCTIONS.forEach((entry) => functionRegistry.register({ ...entry, category: CATEGORY }));
