// ISPRIME, FACTORINT, PRIMES, NEXTPRIME, TOTIENT, MODPOW, MODINV and RATIONAL, which Excel and Google
// Sheets do not have. Checked against sympy 1.14.0 and Python's pow and Fraction over generated cases
// (fixtures/number-theory-reference.json, from tests/tools/generate_number_theory_reference.py), the
// domains and errors both ways, and generated integers against identities each function must keep.
// Generated cases print their seed; rerun one with NUMBER_THEORY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { factorInteger, isPrime, modularInverse, modularPower, nextPrime, primesBetween, totient } from "../../src/engine/functions/number-theory-math.ts";
import { exactFraction, limitDenominator } from "../../src/engine/functions/rational-math.ts";

interface NumberTheoryCase {
  function: string;
  args: (number | string)[];
  expected: unknown;
}

const isNumberTheoryCase = (value: unknown): value is NumberTheoryCase =>
  isObject(value) && typeof Reflect.get(value, "function") === "string" && Array.isArray(Reflect.get(value, "args")) && Reflect.has(value, "expected");

const COLUMNS = ["A1", "B1", "C1"];

/** One argument as the formula writes it: a number from its cell, text (digit text past 2^53, RATIONAL's
 *  part) as a quoted literal, since a cell would read digit text as a number, and an empty one left out. */
const argumentText = (arg: number | string, index: number): string => {
  if (arg === "") return "";
  return typeof arg === "number" ? (COLUMNS[index] ?? "") : `"${arg}"`;
};

/** The formula calling the case's function on its arguments. */
const formulaFor = (testCase: NumberTheoryCase): string => `=${testCase.function}(${testCase.args.map(argumentText).join(",")})`;

/** What the case's formula answers: its spill, or its one value. */
function answerOf(testCase: NumberTheoryCase): unknown {
  const spilled = spilledBeside(formulaFor(testCase), [testCase.args.map((arg) => (typeof arg === "number" ? arg : ""))]);
  const tabular = Array.isArray(testCase.expected);
  return tabular ? spilled : spilled[0]?.[0];
}

/** An error the sheet answers, as its code. */
const codeOf = (value: unknown): unknown => (isSpreadsheetErrorValue(value) ? value.code : value);

describe("the number-theory functions against sympy 1.14.0 and Python", () => {
  const cases = referenceCases("number-theory-reference.json", isNumberTheoryCase);
  [...new Set(cases.map((testCase) => testCase.function))].forEach((name) => {
    it(`${name} over its generated cases`, () =>
      cases
        .filter((testCase) => testCase.function === name)
        .forEach((testCase) => assert.deepEqual(codeOf(answerOf(testCase)), testCase.expected, `${name}(${testCase.args.join(", ")})`)));
  });
});

/** The error code a formula answers (a calculated sheet holds it as its text), or null for a value. */
const errorOf = (formula: string): string | null => {
  const value: CellValue = formulaValue(formula);
  if (isSpreadsheetErrorValue(value)) return value.code;
  return typeof value === "string" && value.startsWith("#") ? value : null;
};

describe("the number-theory functions' domains", () => {
  it("answers the known values", () => {
    const known: [string, CellValue][] = [
      ["=ISPRIME(97)", true],
      ["=ISPRIME(1)", false],
      ["=ISPRIME(0)", false],
      ['=ISPRIME("18446744073709551557")', true],
      ['=ISPRIME("18446744073709551615")', false],
      ["=NEXTPRIME(-7)", 2],
      ["=NEXTPRIME(13)", 17],
      ['=NEXTPRIME("18446744073709551557")', "18446744073709551629"],
      ["=TOTIENT(1)", 1],
      ["=TOTIENT(36)", 12],
      ["=MODPOW(4, 13, 497)", 445],
      ["=MODPOW(3, -1, 11)", 4],
      ["=MODPOW(0, 0, 1)", 0],
      ["=MODPOW(-2, 3, 5)", 2],
      ["=MODINV(3, 11)", 4],
      ["=MODINV(-3, 11)", 7],
      ["=MODINV(5, 1)", 0],
      ["=RATIONAL(PI(), 1000)", "355/113"],
      ["=RATIONAL(0.75)", "3/4"],
      ["=RATIONAL(3)", "3"],
      ["=RATIONAL(-0.5)", "-1/2"],
      ['=RATIONAL(0.75, , "numerator")', 3],
      ['=RATIONAL(0.75, , "DENOMINATOR")', 4],
      ['=RATIONAL(1E20, 1, "numerator")', "100000000000000000000"],
    ];
    known.forEach(([formula, expected]) => assert.equal(formulaValue(formula), expected, formula));
    assert.deepEqual(spilledBeside("=FACTORINT(360)", [[""]]), [
      [2, 3],
      [3, 2],
      [5, 1],
    ]);
    assert.deepEqual(spilledBeside("=PRIMES(10, 30)", [[""]]), [[11], [13], [17], [19], [23], [29]]);
  });
});

describe("the number-theory functions' domains", () => {
  it("answers #NUM! outside the domain and #VALUE! for text that is not digits", () => {
    const numErrors = [
      "=ISPRIME(-7)",
      "=ISPRIME(7.5)",
      "=ISPRIME(2^53+2)",
      '=ISPRIME("18446744073709551616")',
      "=FACTORINT(0)",
      "=FACTORINT(-12)",
      "=TOTIENT(0)",
    ];
    const moreNumErrors = [
      "=MODPOW(2, 3, 0)",
      "=MODPOW(2, -1, 4)",
      "=MODINV(2, 4)",
      "=MODINV(3, -11)",
      "=RATIONAL(0.5, 0)",
      "=RATIONAL(0.5, 1.5)",
      "=PRIMES(1, 200001)",
    ];
    [...numErrors, ...moreNumErrors].forEach((formula) => assert.equal(errorOf(formula), "#NUM!", formula));
    ['=ISPRIME("7a")', '=ISPRIME(" 7")', "=ISPRIME(TRUE)", '=MODPOW(2, "x", 5)', '=RATIONAL(0.5, , "fraction")', '=RATIONAL("half")'].forEach((formula) =>
      assert.equal(errorOf(formula), "#VALUE!", formula),
    );
    ["=FACTORINT(1)", "=PRIMES(24, 28)", "=PRIMES(30, 10)"].forEach((formula) => assert.equal(errorOf(formula), "#CALC!", formula));
  });

  it("reads empty text as #VALUE!, as Excel does, while a blank cell is 0", () => {
    ['=ISPRIME("")', '=FACTORINT("")', '=TOTIENT("")', '=NEXTPRIME("")', '=MODPOW(2, 3, "")', '=RATIONAL(0.5, "")'].forEach((formula) =>
      assert.equal(errorOf(formula), "#VALUE!", formula),
    );
    assert.deepEqual(spilledBeside("=ISPRIME(A1:D1)", [[7, "", '=""', 4]]), [[true, false, "#VALUE!", false]]);
    assert.deepEqual(spilledBeside("=NEXTPRIME(A1:C1)", [[7, "", 4]]), [[11, 2, 5]]);
  });

  it("propagates an argument's error, and refuses a wrong count of arguments", () => {
    assert.equal(errorOf("=ISPRIME(NA())"), "#N/A");
    assert.equal(errorOf("=MODINV(1/0, 7)"), "#DIV/0!");
    assert.equal(errorOf("=RATIONAL(0.5, NA())"), "#N/A");
    ["=ISPRIME()", "=ISPRIME(1, 2)", "=MODPOW(1, 2)", '=RATIONAL(1, 2, "text", 4)', "=PRIMES(1)"].forEach((formula) =>
      assert.equal(errorOf(formula), "#ERROR!", formula),
    );
  });

  it("answers element by element over an array", () => {
    assert.deepEqual(spilledBeside("=ISPRIME({2,4,5})", [[""]]), [[true, false, true]]);
    assert.deepEqual(spilledBeside("=MODINV({2;3}, 7)", [[""]]), [[4], [5]]);
  });
});

const SEED = Number(process.env["NUMBER_THEORY_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const BITS = 64;

/** A random integer of 1 to 64 bits. */
function randomWhole(random: Random): bigint {
  const bits = 1 + Math.floor(random() * BITS);
  const words = Array.from({ length: Math.ceil(bits / 16) }, () => BigInt(Math.floor(random() * 65_536)));
  const value = words.reduce((sum, word) => (sum << 16n) | word, 0n) & ((1n << BigInt(bits)) - 1n);
  return value | (1n << BigInt(bits - 1));
}

describe(`the number-theory identities over generated integers (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const draws = (count: number): bigint[] => Array.from({ length: count }, () => randomWhole(random));

  it("FACTORINT's primes are prime and multiply back to n; TOTIENT is multiplicative over them", () =>
    draws(TRIALS).forEach((n) => {
      const pairs = factorInteger(n) ?? [];
      assert.equal(
        pairs.reduce((product, [prime, exponent]) => product * prime ** BigInt(exponent), 1n),
        n,
        `${n}`,
      );
      assert.ok(
        pairs.every(([prime]) => isPrime(prime)),
        `${n}`,
      );
      const phi = pairs.reduce((product, [prime, exponent]) => product * (prime - 1n) * prime ** BigInt(exponent - 1), 1n);
      assert.equal(totient(n), phi, `${n}`);
    }));

  it("NEXTPRIME is prime, and no number between n and it is", () =>
    draws(TRIALS / 4).forEach((n) => {
      const next = nextPrime(n);
      assert.ok(next > n && isPrime(next), `${n}`);
      assert.deepEqual(primesBetween(n + 1n, next), [next], `${n}`);
    }));

  it("MODINV times a is 1 mod m when it exists, and MODPOW follows a^(e+f) = a^e·a^f", () =>
    draws(TRIALS).forEach((m) => {
      const [a = 1n, e = 1n, f = 1n] = draws(3);
      const inverse = modularInverse(a, m);
      if (inverse !== null) assert.equal((((a % m) + m) * inverse) % m, 1n % m, `${a}, ${m}`);
      assert.equal(modularPower(a, e + f, m), ((modularPower(a, e, m) ?? 0n) * (modularPower(a, f, m) ?? 0n)) % m, `${a}, ${e}, ${f}, ${m}`);
    }));

  it("RATIONAL's fraction keeps within its bound and is no farther from x than any of the bound's neighbours", () =>
    Array.from({ length: TRIALS }, () => (random() - 0.5) * 10 ** Math.floor(random() * 8)).forEach((x) => {
      const bound = BigInt(1 + Math.floor(random() * 1000));
      const fraction = limitDenominator(exactFraction(x), bound);
      assert.ok(fraction.denominator >= 1n && fraction.denominator <= bound, `${x}`);
      const exact = exactFraction(x);
      // |n/d − x|·d·D as an exact integer, so two fractions' distances compare by cross-multiplying.
      const gap = (n: bigint, d: bigint): bigint => {
        const difference = n * exact.denominator - exact.numerator * d;
        return difference < 0n ? -difference : difference;
      };
      const chosen = gap(fraction.numerator, fraction.denominator);
      Array.from({ length: Number(bound) }, (_, k) => BigInt(k + 1)).forEach((d) => {
        const nearest = (exact.numerator * d) / exact.denominator;
        [nearest - 1n, nearest, nearest + 1n].forEach((n) => assert.ok(chosen * d <= gap(n, d) * fraction.denominator, `${x}, ${bound}: ${n}/${d}`));
      });
    }));
});
