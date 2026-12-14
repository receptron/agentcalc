// POLYDIV, POLYGCD, POLYFACTOR and APART, which Excel and Google Sheets do not have. Checked against sympy
// 1.14.0's div, gcd, factor_list and apart (fixtures/polynomial-algebra-reference.json, from
// tests/tools/generate_polynomial_algebra_reference.py), the errors both ways, and generated polynomials
// against what each answer must satisfy exactly. Generated cases print their seed; rerun one with
// POLYALGEBRA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { contentOf, factorPrimitive, rationalContent } from "../../src/engine/functions/integer-polynomial-factor-math.ts";
import { partialFractions } from "../../src/engine/functions/partial-fraction-math.ts";
import {
  fraction,
  polyAdd,
  polyDivide,
  polyGcd,
  polyMultiply,
  polyPower,
  polyScale,
  type RationalPolynomial,
} from "../../src/engine/functions/rational-polynomial-math.ts";

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((x) => typeof x === "number");
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((x) => typeof x === "string");

/** One list of the fixture's cases, each checked by `isCase`. */
function fixtureCases<T>(kind: string, isCase: (value: unknown) => value is T): T[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/polynomial-algebra-reference.json", import.meta.url), "utf8"));
  const cases: unknown = isObject(parsed) ? Reflect.get(parsed, "cases") : undefined;
  const list: unknown = isObject(cases) ? Reflect.get(cases, kind) : undefined;
  assert.ok(Array.isArray(list) && list.length > 0 && list.every(isCase), `the fixture holds ${kind} cases`);
  return list.filter(isCase);
}

interface DivCase {
  a: number[];
  b: number[];
  quotient: string[];
  remainder: string[];
}
const isDivCase = (v: unknown): v is DivCase =>
  isObject(v) &&
  isNumbers(Reflect.get(v, "a")) &&
  isNumbers(Reflect.get(v, "b")) &&
  isTexts(Reflect.get(v, "quotient")) &&
  isTexts(Reflect.get(v, "remainder"));

interface GcdCase {
  a: number[];
  b: number[];
  gcd: string[];
}
const isGcdCase = (v: unknown): v is GcdCase =>
  isObject(v) && isNumbers(Reflect.get(v, "a")) && isNumbers(Reflect.get(v, "b")) && isTexts(Reflect.get(v, "gcd"));

interface Listed {
  multiplicity?: number;
  power?: number;
  factor?: string[];
  numerator?: string[];
  base?: string[];
}
const isListed = (v: unknown): v is Listed => isObject(v);

interface FactorCase {
  coefficients: number[];
  content: string;
  factors: Listed[];
}
const isFactorCase = (v: unknown): v is FactorCase => {
  const factors: unknown = isObject(v) ? Reflect.get(v, "factors") : undefined;
  return (
    isObject(v) &&
    isNumbers(Reflect.get(v, "coefficients")) &&
    typeof Reflect.get(v, "content") === "string" &&
    Array.isArray(factors) &&
    factors.every(isListed)
  );
};

interface ApartCase {
  numerator: number[];
  denominator: number[];
  terms: Listed[];
}
const isApartCase = (v: unknown): v is ApartCase => {
  const terms: unknown = isObject(v) ? Reflect.get(v, "terms") : undefined;
  return isObject(v) && isNumbers(Reflect.get(v, "numerator")) && isNumbers(Reflect.get(v, "denominator")) && Array.isArray(terms) && terms.every(isListed);
};

/** "n/d" as the double the engine writes for it. */
function valueOf(text: string): number {
  const [numerator = "", denominator = "1"] = text.split("/");
  return Number(BigInt(numerator)) / Number(BigInt(denominator));
}

const LARGEST_EXACT = 2n ** 53n;
/** Whether "n/d" has a part past 2^53, which the engine answers as #NUM!. */
const pastExact = (text: string): boolean => text.split("/").some((part) => (BigInt(part) < 0n ? -BigInt(part) : BigInt(part)) > LARGEST_EXACT);

/** The expected grid, or #NUM! when any exact value in it is past 2^53. */
const expectedOr = (texts: readonly string[], grid: CellValue[][]): CellValue[][] | string => (texts.some(pastExact) ? "#NUM!" : grid);

/** What a formula spills, or its error's code. */
function answerOf(formula: string): CellValue[][] | string {
  const code = errorOf(formula);
  return code ?? spilled(formula);
}

const literal = (values: readonly number[]): string => `{${values.map(String).join(",")}}`;
const zeroIfEmpty = (cells: number[]): number[] => (cells.length === 0 ? [0] : cells);
const padTo = (cells: readonly CellValue[], width: number, filler: CellValue): CellValue[] => [
  ...cells,
  ...Array.from({ length: width - cells.length }, () => filler),
];
const spilled = (formula: string): CellValue[][] => spilledBeside(formula, [[""]]);

const errorOf = (formula: string): string | null => {
  const value = formulaValue(formula);
  if (isSpreadsheetErrorValue(value)) return value.code;
  return typeof value === "string" && value.startsWith("#") ? value : null;
};

describe("POLYDIV and POLYGCD against sympy's div and gcd", () => {
  it("answers each quotient and remainder exactly", () => {
    fixtureCases("div", isDivCase).forEach(({ a, b, quotient, remainder }) => {
      const lines = [zeroIfEmpty(quotient.map(valueOf)), zeroIfEmpty(remainder.map(valueOf))];
      const width = Math.max(...lines.map((line) => line.length));
      const formula = `=POLYDIV(${literal(a)}, ${literal(b)})`;
      assert.deepEqual(
        answerOf(formula),
        expectedOr(
          [...quotient, ...remainder],
          lines.map((line) => padTo(line, width, 0)),
        ),
        formula,
      );
    });
  });

  it("answers each monic greatest common divisor exactly", () => {
    fixtureCases("gcd", isGcdCase).forEach(({ a, b, gcd }) => {
      const formula = `=POLYGCD(${literal(a)}, ${literal(b)})`;
      assert.deepEqual(answerOf(formula), expectedOr(gcd, [zeroIfEmpty(gcd.map(valueOf))]), formula);
    });
  });
});

describe("POLYFACTOR and APART against sympy's factor_list and apart", () => {
  it("answers the content and each irreducible factor with its multiplicity", () => {
    fixtureCases("factor", isFactorCase).forEach(({ coefficients, content, factors }) => {
      const rows: CellValue[][] = [[1, valueOf(content)], ...factors.map((f) => [f.multiplicity ?? 0, ...(f.factor ?? []).map(valueOf)])];
      const width = Math.max(...rows.map((row) => row.length));
      const formula = `=POLYFACTOR(${literal(coefficients)})`;
      const texts = [content, ...factors.flatMap((f) => f.factor ?? [])];
      assert.deepEqual(
        answerOf(formula),
        expectedOr(
          texts,
          rows.map((row) => padTo(row, width, "")),
        ),
        formula,
      );
    });
  });

  it("answers each partial fraction as power, numerator and base", () => {
    fixtureCases("apart", isApartCase).forEach(({ numerator, denominator, terms }) => {
      const tops = terms.map((t) => zeroIfEmpty((t.numerator ?? []).map(valueOf)));
      const bases = terms.map((t) => (t.base ?? []).map(valueOf));
      const [topWidth, baseWidth] = [Math.max(...tops.map((t) => t.length)), Math.max(...bases.map((b) => b.length))];
      const rows = terms.map((t, k) => [t.power ?? 0, ...padTo(tops[k] ?? [], topWidth, ""), ...padTo(bases[k] ?? [], baseWidth, "")]);
      const formula = `=APART(${literal(numerator)}, ${literal(denominator)})`;
      assert.deepEqual(
        answerOf(formula),
        expectedOr(
          terms.flatMap((t) => [...(t.numerator ?? []), ...(t.base ?? [])]),
          rows,
        ),
        formula,
      );
    });
  });

  // (x − 5)…(x + 5) times a degree-10 factor and −1: no prime below 200 keeps it square-free.
  it("factors a polynomial whose small primes are all unsuitable", () => {
    const coefficients = [
      0, -1606268664000, -200562959606400, 15260035488060, 564199652275656, -39997973573435, -572148860963706, 40807666436326, 262990612091672, -17820415044934,
      -61629990866019, 3715733109449, 7616722751908, -375835051669, -477239449919, 17343534954, 12009964509, -286139610, 59010344, -94989, -5208045, -152,
    ];
    const rows = spilled(`=POLYFACTOR(${literal(coefficients)})`);
    assert.deepEqual(rows[0]?.slice(0, 2), [1, -1]);
    assert.deepEqual(
      rows.slice(1, 12).map((row) => row.slice(0, 3)),
      [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((constant) => [1, constant, 1]),
    );
    assert.deepEqual(rows[12], [1, -111546435, -13927983306, 896464085, 18795380286, -1406341946, -4829027339, 291668309, 227432131, 103349, 5208045, 152]);
  });
});

describe("the exact polynomial functions' layout and errors", () => {
  it("lays out along a column, answers one part on request, and reads fractions as RATIONAL does", () => {
    assert.deepEqual(spilled("=POLYDIV({-6;11;-6;1}, {-1;1})"), [
      [6, 0],
      [-5, 0],
      [1, 0],
    ]);
    assert.deepEqual(spilled('=POLYDIV({-6,11,-6,1}, {-1,1}, "QUOTIENT")'), [[6, -5, 1]]);
    assert.deepEqual(spilled('=POLYDIV({1,0,1}, {0,1}, "remainder")'), [[1]]);
    assert.deepEqual(
      spilledBeside("=POLYGCD(A1:B1, A2:B2)", [
        [1 / 3, 1],
        [2 / 3, 2],
      ]),
      [[1 / 3, 1]],
    );
    assert.deepEqual(spilled("=POLYGCD({2,2}, {4,4})"), [[2, 2]]);
    assert.deepEqual(spilled("=POLYGCD({0}, {0})"), [[0]]);
    assert.deepEqual(spilled("=POLYFACTOR({0})"), [[1, 0]]);
    assert.deepEqual(spilledBeside("=POLYFACTOR(A1:C1)", [[-1 / 2, 0, 1 / 2]]), [
      [1, 1 / 2, ""],
      [1, -1, 1],
      [1, 1, 1],
    ]);
    assert.deepEqual(spilled("=APART({0}, {1, 1})"), [[1, 0, 1]]);
    assert.deepEqual(spilled("=APART({2, 2}, {1, 1})"), [[1, 2, 1]]);
  });

  it("refuses a zero divisor, a wrong part, text and a two-dimensional range, and propagates errors", () => {
    assert.equal(errorOf("=POLYDIV({1,2}, {0,0})"), "#DIV/0!");
    assert.equal(errorOf("=APART({1}, {0})"), "#DIV/0!");
    assert.equal(errorOf('=POLYDIV({1,2}, {1}, "both")'), "#VALUE!");
    assert.equal(errorOf('=POLYGCD({1,"a"}, {1})'), "#VALUE!");
    assert.equal(errorOf("=POLYFACTOR({1,2;3,4})"), "#VALUE!");
    assert.equal(errorOf("=APART({1}, NA())"), "#N/A");
  });

  it("answers #NUM! past 2^53 or past the largest degree it factors", () => {
    const highPower = literal([...Array.from({ length: 36 }, () => 0), 1]);
    assert.equal(errorOf(`=POLYDIV(${highPower}, {1, 3})`), "#NUM!");
    assert.equal(errorOf(`=POLYFACTOR(${literal([...Array.from({ length: 61 }, () => 0), 1])})`), "#NUM!");
    assert.equal(errorOf(`=APART({1}, ${literal([1, ...Array.from({ length: 61 }, () => 0), 1])})`), "#NUM!");
    assert.equal(errorOf("=POLYFACTOR({0, 1E+200, 1})"), "#NUM!");
    assert.equal(errorOf("=APART(1, {0, 1E+200, 1})"), "#NUM!");
    assert.deepEqual(spilledBeside("=POLYDIV(A1, A1)", [[Infinity]]), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=POLYGCD(A1, 2)", [[Infinity]]), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=POLYDIV(A1, 1)", [["1.5"]]), [[1.5], [0]]);
    assert.equal(formulaValue('=POLYDIV("1 1/2", 1)'), "#VALUE!");
  });

  it("is refused with too few or too many arguments", () => {
    ["=POLYDIV({1})", '=POLYDIV({1}, {1}, "quotient", 1)', "=POLYGCD({1})", "=POLYFACTOR()", "=POLYFACTOR({1}, {1})", "=APART({1})"].forEach((formula) =>
      assert.equal(errorOf(formula), "#ERROR!", formula),
    );
  });
});

const SEED = Number(process.env["POLYALGEBRA_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const MAX_FACTORS = 4;
const MAX_POWER = 3;
const COEFFICIENT_RANGE = 9;

const whole = (random: Random, range: number): bigint => BigInt(Math.floor(random() * (2 * range + 1)) - range);
const nonZero = (random: Random, range: number): bigint => {
  const value = whole(random, range);
  return value === 0n ? 1n : value;
};

/** A random polynomial of the given degree with whole coefficients, over a small denominator. */
const randomPolynomial = (random: Random, degree: number): Fraction[] =>
  Array.from({ length: degree + 1 }, (_, k) =>
    fraction(k === degree ? nonZero(random, COEFFICIENT_RANGE) : whole(random, COEFFICIENT_RANGE), nonZero(random, 4)),
  );

/** A product of random factors of degree 1 to 3 raised to random powers, so repeated factors occur. */
const randomProduct = (random: Random): Fraction[] =>
  Array.from({ length: 1 + Math.floor(random() * MAX_FACTORS) }).reduce<Fraction[]>(
    (product) => polyMultiply(product, polyPower(randomPolynomial(random, 1 + Math.floor(random() * 3)), 1 + Math.floor(random() * MAX_POWER))),
    [fraction(1n)],
  );

const sameValue = (a: RationalPolynomial, b: RationalPolynomial): boolean => polyAdd(a, polyScale(b, fraction(-1n))).length === 0;

describe(`the exact polynomial functions over generated polynomials (seed ${SEED})`, () => {
  const random = seededRandom(SEED);

  it("divides so that quotient·divisor + remainder = dividend with the remainder of lower degree", () => {
    Array.from({ length: TRIALS }).forEach(() => {
      const [a, b] = [randomProduct(random), randomPolynomial(random, Math.floor(random() * 4))];
      const { quotient, remainder } = polyDivide(a, b);
      assert.ok(sameValue(polyAdd(polyMultiply(quotient, b), remainder), a), `seed ${SEED}`);
      assert.ok(remainder.length < b.length, `seed ${SEED}`);
    });
  });

  it("finds a gcd that divides both and leaves coprime cofactors", () => {
    Array.from({ length: TRIALS }).forEach(() => {
      const common = randomProduct(random);
      const [a, b] = [polyMultiply(common, randomProduct(random)), polyMultiply(common, randomProduct(random))];
      const gcd = polyGcd(a, b);
      assert.equal(polyDivide(a, gcd).remainder.length + polyDivide(b, gcd).remainder.length, 0, `seed ${SEED}`);
      assert.equal(polyGcd(polyDivide(a, gcd).quotient, polyDivide(b, gcd).quotient).length, 1, `seed ${SEED}`);
      assert.equal(polyDivide(gcd, common).remainder.length, 0, `seed ${SEED}`);
    });
  });

  it("factors into primitive factors whose product with the content is the polynomial", () => {
    Array.from({ length: TRIALS }).forEach(() => {
      const polynomial = randomProduct(random);
      const { content, primitive } = rationalContent(polynomial);
      const factors = factorPrimitive(primitive);
      assert.ok(factors !== null, `seed ${SEED}`);
      const product = (factors ?? []).reduce<Fraction[]>(
        (acc, { factor, multiplicity }) =>
          polyMultiply(
            acc,
            polyPower(
              factor.map((c) => fraction(c)),
              multiplicity,
            ),
          ),
        [content],
      );
      assert.ok(sameValue(product, polynomial), `seed ${SEED}`);
      (factors ?? []).forEach(({ factor }) => {
        assert.ok((factor.at(-1) ?? 0n) > 0n, `seed ${SEED}`);
        assert.equal(contentOf(factor), 1n, `seed ${SEED}: ${factor.join(",")} is not primitive`);
      });
    });
  });

  it("splits into partial fractions that sum back to numerator/denominator", () => {
    Array.from({ length: TRIALS }).forEach(() => {
      const [numerator, denominator] = [randomPolynomial(random, Math.floor(random() * 6)), randomProduct(random)];
      const terms = partialFractions(numerator, denominator) ?? [];
      terms.forEach((term) =>
        assert.equal(polyDivide(denominator, polyPower(term.base, term.power)).remainder.length, 0, `seed ${SEED}: a base power that does not divide`),
      );
      const sum = terms.reduce<Fraction[]>(
        (acc, term) => polyAdd(acc, polyMultiply(term.numerator, polyDivide(denominator, polyPower(term.base, term.power)).quotient)),
        [],
      );
      assert.ok(sameValue(sum, numerator), `seed ${SEED}`);
      terms.filter((term) => term.base.length > 1).forEach((term) => assert.ok(term.numerator.length < term.base.length, `seed ${SEED}`));
    });
  });
});
