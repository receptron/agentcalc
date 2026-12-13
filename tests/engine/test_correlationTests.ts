// CORREL.TEST and CORRMATRIX's "kendall", which Excel does not have. Checked against references
// computed from exact arithmetic and checked against scipy.stats and pandas (the fixtures written by
// tests/tools/generate_correlation_tests_reference.py), against independent references over
// generated samples (the closed-form t distribution, and Kendall's exact p by enumerating every
// ordering), and the argument rules. Generated cases print their seed; rerun one with
// CORRELATION_TEST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, pick, type Random } from "./seededRandom.ts";
import { correlationTail, kendallExactTail } from "../../src/engine/functions/correlation-tests-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;
const ABSOLUTE_FLOOR = 1e-300;

const isClose = (actual: unknown, expected: number, tolerance = RELATIVE_TOLERANCE, floor = ABSOLUTE_FLOOR): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + floor;

/** A fixture value: a number written in full, or an error's text. */
const matches = (actual: CellValue | undefined, expected: string): boolean =>
  expected.startsWith("#") ? actual === expected : isClose(actual, Number(expected));

interface ReferenceCase {
  formula: string;
  columns: number[][];
  value: string;
}

interface MatrixCase {
  formula: string;
  columns: (number | null)[][];
  values: string[][];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isColumnsOf =
  (isCell: (cell: unknown) => boolean) =>
  (value: unknown): boolean =>
    Array.isArray(value) && value.every((column) => Array.isArray(column) && column.every(isCell));
const isNumber = (cell: unknown): boolean => typeof cell === "number";
const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "value") === "string" &&
  isColumnsOf(isNumber)(Reflect.get(value, "columns"));
const isMatrixCase = (value: unknown): value is MatrixCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  isColumnsOf((cell) => cell === null || isNumber(cell))(Reflect.get(value, "columns")) &&
  isColumnsOf((cell) => typeof cell === "string")(Reflect.get(value, "values"));

const correlationCases = referenceCases("correlation-tests-reference.json", isReferenceCase);
const matrixCases = referenceCases("corrmatrix-kendall-reference.json", isMatrixCase);
const sizeOf = ({ columns }: ReferenceCase): number => columns[0]?.length ?? 0;

describe("against references from exact arithmetic, checked against scipy.stats and pandas", () => {
  it("answers every CORREL.TEST case of the fixture within 1e-9", () => {
    correlationCases.forEach(({ formula, columns, value }) => {
      const [answer] = valuesOf([formula], columns);
      assert.ok(matches(answer, value), `${formula}: ${String(answer)} vs ${value}`);
    });
  });

  it("covers each method, Kendall's exact and normal p, and the cases scipy answers NaN", () => {
    const kendall = correlationCases.filter(({ formula }) => formula.includes('"kendall"'));
    assert.ok(kendall.some((test) => sizeOf(test) <= 33) && kendall.some((test) => sizeOf(test) > 33));
    assert.ok(correlationCases.some(({ formula }) => formula.includes('"spearman"')));
    assert.ok(correlationCases.some(({ formula }) => !formula.includes('"')));
    assert.ok(correlationCases.some(({ value }) => value === "#DIV/0!"));
  });

  it("answers pandas' Kendall matrix for every CORRMATRIX case of the fixture", () => {
    matrixCases.forEach(({ formula, columns, values }) => {
      const height = Math.max(...columns.map((column) => column.length));
      const rows = Array.from({ length: height }, (_, row) => columns.map((column) => column[row] ?? ""));
      const answer = spilledBeside(formula, rows);
      values.forEach((row, r) =>
        row.forEach((value, c) => assert.ok(matches(answer[r]?.[c], value), `${formula} [${r},${c}]: ${String(answer[r]?.[c])} vs ${value}`)),
      );
    });
  });
});

const ISSUE_X = [1, 2, 3, 4, 5, 6];
const ISSUE_Y = [2, 1, 4, 3, 6, 5];
const answer = (formula: string, columns: (number | string)[][] = [ISSUE_X, ISSUE_Y]): CellValue | undefined => valuesOf([formula], columns)[0];

describe("CORREL.TEST's arguments", () => {
  it("answers scipy's p for the issue's example, Pearson by default", () => {
    [
      ["=CORREL.TEST(A1:A6,B1:B6)", 0.04156268221574357],
      ['=CORREL.TEST(A1:A6,B1:B6,"pearson")', 0.04156268221574357],
      ['=CORREL.TEST(A1:A6,B1:B6,"Spearman")', 0.04156268221574335],
      ['=CORREL.TEST(A1:A6,B1:B6,"KENDALL")', 0.1361111111111111],
      ["=CORREL.TEST(A1:A6,B1:B6,)", 0.04156268221574357],
    ].forEach(([formula = "", expected = 0]) => assert.ok(isClose(answer(String(formula)), Number(expected)), String(formula)));
  });

  it("is #VALUE! for another method, and an error as the method is the answer", () => {
    assert.equal(answer('=CORREL.TEST(A1:A6,B1:B6,"kendal")'), "#VALUE!");
    assert.equal(answer("=CORREL.TEST(A1:A6,B1:B6,1)"), "#VALUE!");
    assert.equal(answer("=CORREL.TEST(A1:A6,B1:B6,TRUE)"), "#VALUE!");
    assert.equal(answer("=CORREL.TEST(A1:A6,B1:B6,NA())"), "#N/A");
  });

  it("is the first error in either range, and #N/A for ranges of different sizes, as CORREL", () => {
    assert.equal(answer("=CORREL.TEST(A1:A6,B1:B6)", [ISSUE_X, [2, 1, "=1/0", 3, 6, 5]]), "#DIV/0!");
    assert.equal(answer("=CORREL.TEST(A1:A6,B1:B5)"), answer("=CORREL(A1:A6,B1:B5)"));
    assert.equal(answer('=CORREL.TEST(A1:A6,B1:B6,"kendal")', [ISSUE_X, [2, 1, "=NA()", 3, 6, 5]]), "#N/A");
  });

  it("skips a pair with a blank or text in either range, as CORREL", () => {
    const withGaps = [
      [1, 2, "", 3, 4, "x", 5, 6],
      [2, 1, 9, 4, 3, 7, 6, 5],
    ];
    ["", ',"spearman"', ',"kendall"'].forEach((method) =>
      assert.ok(isClose(answer(`=CORREL.TEST(A1:A8,B1:B8${method})`, withGaps), Number(answer(`=CORREL.TEST(A1:A6,B1:B6${method})`))), method),
    );
  });
});

describe("CORREL.TEST's arguments", () => {
  it("is #DIV/0! for a side that never varies or fewer than two pairs, as the coefficient", () => {
    ["", ',"spearman"', ',"kendall"'].forEach((method) => {
      assert.equal(
        answer(`=CORREL.TEST(A1:A4,B1:B4${method})`, [
          [1, 2, 3, 4],
          [7, 7, 7, 7],
        ]),
        "#DIV/0!",
        method,
      );
      assert.equal(answer(`=CORREL.TEST(A1:A1,B1:B1${method})`, [[1], [2]]), "#DIV/0!", method);
      assert.equal(
        answer(`=CORREL.TEST(A1:A3,B1:B3${method})`, [
          ["a", "b", 1],
          [1, 2, 3],
        ]),
        "#DIV/0!",
        method,
      );
    });
  });

  it("answers scipy's p for two pairs: 1 for Pearson and Kendall, and #DIV/0! (NaN) for Spearman", () => {
    const two = [
      [1, 2],
      [3, 5],
    ];
    assert.equal(answer("=CORREL.TEST(A1:A2,B1:B2)", two), 1);
    assert.equal(answer('=CORREL.TEST(A1:A2,B1:B2,"kendall")', two), 1);
    assert.equal(answer('=CORREL.TEST(A1:A2,B1:B2,"spearman")', two), "#DIV/0!");
  });

  it("is 0 for a perfect Pearson or Spearman correlation past two pairs, and 1 for none", () => {
    const line = [
      [1, 2, 3, 4, 5],
      [3, 5, 7, 9, 11],
    ];
    assert.equal(answer("=CORREL.TEST(A1:A5,B1:B5)", line), 0);
    assert.equal(answer('=CORREL.TEST(A1:A5,B1:B5,"spearman")', line), 0);
    assert.ok(isClose(answer('=CORREL.TEST(A1:A5,B1:B5,"kendall")', line), 2 / 120));
    assert.equal(
      answer("=CORREL.TEST(A1:A5,B1:B5)", [
        [1, 2, 3, 4, 5],
        [1, 3, 2, 3, 1],
      ]),
      1,
    );
  });
});

describe("the t tail of a correlation", () => {
  it("is 0 at a perfect correlation and 1 at none, a coefficient a hair past ±1 read as ±1", () => {
    [1, -1, 1 + Number.EPSILON, -1 - Number.EPSILON].forEach((r) => assert.equal(correlationTail(r, 10), 0, String(r)));
    assert.equal(correlationTail(0, 10), 1);
  });
});

describe("Kendall's exact p", () => {
  it("is twice the share of orderings with at most that many discordant pairs, and 1 at the middle", () => {
    assert.equal(kendallExactTail(2, 0), 1);
    assert.equal(kendallExactTail(4, 3), 1);
    assert.ok(isClose(kendallExactTail(3, 0), 2 / 6));
    assert.ok(isClose(kendallExactTail(5, 1), 2 / 24));
    assert.ok(isClose(kendallExactTail(6, 3), 0.1361111111111111));
  });

  it("is 0 where n! overflows, as scipy answers, and 2 / (n − 1)! for one pair out of order", () => {
    assert.equal(kendallExactTail(171, 0), 0);
    assert.equal(kendallExactTail(172, 1), 0);
    assert.ok(kendallExactTail(170, 0) > 0);
    assert.ok(kendallExactTail(171, 1) > 0);
  });

  it("is exact past 33 untied pairs when at most one pair is out of order, as scipy", () => {
    const xs = Array.from({ length: 40 }, (_, index) => index + 1);
    const swapped = [2, 1, ...xs.slice(2)];
    const factorial39 = Array.from({ length: 39 }, (_, index) => index + 1).reduce((product, k) => product * k, 1);
    assert.ok(isClose(answer('=CORREL.TEST(A1:A40,B1:B40,"kendall")', [xs, swapped]), 2 / factorial39));
    assert.ok(isClose(answer('=CORREL.TEST(A1:A40,B1:B40,"kendall")', [xs, xs]), 2 / (factorial39 * 40)));
  });
});

// ---------------------------------------------------------------- generated samples

const baseSeed = Number(process.env["CORRELATION_TEST_SEED"] ?? Date.now() % 1_000_000);
const CASES = 150;
const LARGEST_SAMPLE = 30;
const LARGEST_ENUMERATED = 7;
const CLOSED_FORM_FLOOR = 1e-12;
const COEFFICIENT_METHODS: readonly (readonly [string, string])[] = [
  ["CORREL", ""],
  ["SPEARMAN", ',"spearman"'],
];

/** P(|T| ≥ |t|) for Student's t with integer ν, from sin θ = |r| (Abramowitz & Stegun 26.7.3–4):
 *  the closed form, independent of the incomplete beta the engine uses. */
function closedFormTail(r: number, df: number): number {
  const theta = Math.asin(Math.min(1, Math.abs(r)));
  const cosSquared = 1 - r * r;
  const terms = (first: number, start: number): number =>
    Array.from({ length: Math.max(0, Math.floor((df - start) / 2)) }, (_, k) => start + 2 * k).reduce(
      (state, power) => {
        const term = (state.term * power * cosSquared) / (power + 1);
        return { term, sum: state.sum + term };
      },
      { term: first, sum: first },
    ).sum;
  const inside = df % 2 === 1 ? (2 / Math.PI) * (theta + Math.sin(theta) * Math.cos(theta) * (df > 1 ? terms(1, 2) : 0)) : Math.sin(theta) * terms(1, 1);
  return 1 - inside;
}

const sample = (random: Random, size: number, digits: number): number[] =>
  Array.from({ length: size }, () => Math.round((random() * 200 - 50) * 10 ** digits) / 10 ** digits);

/** Every ordering of 0..n−1. */
const orderings = (n: number): number[][] =>
  n === 0 ? [[]] : orderings(n - 1).flatMap((order) => Array.from({ length: n }, (_, at) => [...order.slice(0, at), n - 1, ...order.slice(at)]));

const kendallS = (xs: readonly number[], ys: readonly number[]): number =>
  xs.reduce(
    (sum, x, i) =>
      sum + xs.slice(i + 1).reduce((inner, laterX, offset) => inner + Math.sign(laterX - x) * Math.sign((ys[i + 1 + offset] ?? 0) - (ys[i] ?? 0)), 0),
    0,
  );

/** Kendall's two-sided p by enumeration: the share of orderings of y whose |S| is at least the sample's. */
function enumeratedKendall(xs: readonly number[], ys: readonly number[]): number {
  const observed = Math.abs(kendallS(xs, ys));
  const ranks = orderings(xs.length);
  return ranks.filter((order) => Math.abs(kendallS(xs, order)) >= observed).length / ranks.length;
}

const varies = (values: readonly number[]): boolean => values.some((value) => value !== values[0]);

/** The same p, or the same error. */
const sameP = (actual: CellValue | undefined, expected: CellValue | undefined): boolean =>
  typeof expected === "number" ? isClose(actual, expected) : actual === expected;

const distinctSample = (random: Random, size: number): number[] => {
  const pool = Array.from({ length: size * 3 }, (_, index) => index - size);
  return Array.from({ length: size }, () => pool.splice(Math.floor(random() * pool.length), 1)[0] ?? 0);
};

describe(`generated samples (seed ${baseSeed}; rerun with CORRELATION_TEST_SEED=${baseSeed})`, () => {
  it("Pearson's and Spearman's p equal the closed-form t tail at their coefficient", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach((_, index) => {
      const size = 3 + Math.floor(random() * (LARGEST_SAMPLE - 2));
      const columns = [sample(random, size, pick(random, [0, 1, 2])), sample(random, size, pick(random, [0, 1, 2]))];
      const [coefficient, method] = pick(random, COEFFICIENT_METHODS);
      const ranges = `A1:A${size},B1:B${size}`;
      const [r, p] = valuesOf([`=${coefficient}(${ranges})`, `=CORREL.TEST(${ranges}${method})`], columns);
      if (typeof r !== "number") return assert.equal(p, r, `case ${index}`);
      assert.ok(isClose(p, closedFormTail(r, size - 2), RELATIVE_TOLERANCE, CLOSED_FORM_FLOOR), `case ${index} ${coefficient} n=${size}: ${String(p)}`);
    });
  });

  it("Kendall's p for untied samples equals the share of orderings at least as far apart", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach((_, index) => {
      const size = 2 + Math.floor(random() * (LARGEST_ENUMERATED - 1));
      const [xs, ys] = [distinctSample(random, size), distinctSample(random, size)];
      const [p] = valuesOf([`=CORREL.TEST(A1:A${size},B1:B${size},"kendall")`], [xs, ys]);
      assert.ok(isClose(p, enumeratedKendall(xs, ys)), `case ${index} n=${size}: ${String(p)}`);
    });
  });

  it("each method's p lies in [0, 1], #DIV/0! when a side never varies, and does not change when the sides swap or one is negated", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach((_, index) => {
      const size = 3 + Math.floor(random() * (LARGEST_SAMPLE - 2));
      const [xs, ys] = [sample(random, size, pick(random, [0, 1])), sample(random, size, pick(random, [0, 1]))];
      const method = pick(random, ["", ',"spearman"', ',"kendall"']);
      const formula = `=CORREL.TEST(A1:A${size},B1:B${size}${method})`;
      const [p] = valuesOf([formula], [xs, ys]);
      const label = `case ${index}: ${JSON.stringify([xs, ys])}${method} ${String(p)}`;
      if (!varies(xs) || !varies(ys)) assert.equal(p, "#DIV/0!", label);
      else assert.ok(typeof p === "number" && p >= 0 && p <= 1, label);
      assert.ok(sameP(valuesOf([formula], [ys, xs])[0], p), `${label} swapped`);
      assert.ok(sameP(valuesOf([formula], [xs, ys.map((y) => -y)])[0], p), `${label} negated`);
    });
  });
});
