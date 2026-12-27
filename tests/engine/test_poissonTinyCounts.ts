/**
 * POISSON.REG and GLM's Poisson log fit without a constant over counts far below 1 (#720): where the usual start fails,
 * a fit the positive counts' rows identify is retried from coefficients of 0, and matches
 * tests/tools/generate_poisson_tiny_counts_reference.py's maximum in every unit of x.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { crossNonzero, positiveRowsSpan, zeroRetryEligible } from "../../src/engine/functions/glm-zero-retry-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

interface TinyTable {
  name: string;
  rows: number[][];
  coefficients: number[];
  errors: number[];
}

const isTinyTable = (value: unknown): value is TinyTable =>
  typeof value === "object" && value !== null && "name" in value && "rows" in value && "coefficients" in value && "errors" in value;

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/poisson-tiny-counts-reference.json", import.meta.url), "utf8"));
const TABLES: TinyTable[] =
  typeof fixture === "object" && fixture !== null && "tables" in fixture && Array.isArray(fixture.tables) ? fixture.tables.filter(isTinyTable) : [];
const SCALES = [1, 1e-12, 1e12, 3, 0.001, 1e150, 1e-150];
// x times a scale that is no power of two rounds, which moves the maximum by a few of its own roundings.
const RELATIVE_TOLERANCE = 1e-12;
const FORMULAS = ["POISSON.REG(A1:A{n},B1:C{n},FALSE)", 'GLM(A1:A{n},B1:C{n},"poisson","log",FALSE)'];

const cellsOf = (formula: string, rows: number[][]): CellValue[][] => spilledBeside(`=${formula.replaceAll("{n}", String(rows.length))}`, rows);
const scaledRows = (rows: number[][], scale: number): number[][] => rows.map(([y = 0, x1 = 0, x2 = 0]) => [y, x1 * scale, x2 * scale]);
const relativeGap = (value: CellValue | undefined, reference: number): number => Math.abs(Number(value) / reference - 1);

describe("POISSON.REG and GLM over counts far below 1, without a constant", () => {
  it("has #720's two tables", () => assert.equal(TABLES.length, 2));

  TABLES.forEach(({ name, rows, coefficients, errors }) => {
    FORMULAS.forEach((formula) => {
      it(`fits ${name} through ${formula.split("(")[0]} in every unit of x`, () => {
        SCALES.forEach((scale) => {
          const table = cellsOf(formula, scaledRows(rows, scale));
          ["x1", "x2"].forEach((label, at) => {
            const [, coefficient, error] = table.find((cells) => cells[0] === label) ?? [];
            const gaps = [relativeGap(Number(coefficient) * scale, coefficients[at] ?? 0), relativeGap(Number(error) * scale, errors[at] ?? 0)];
            assert.ok(
              gaps.every((gap) => gap <= RELATIVE_TOLERANCE),
              `${name} ${label} at ${scale}: ${coefficient}, ${error}`,
            );
          });
        });
      });
    });
  });

  it("still answers #NUM! where the positive counts' rows are parallel or a combination of x separates the zero counts", () => {
    const parallel = [
      [0, -0.24, 2.84],
      [7e-144, 0.69, 1.38],
      [2e-144, 2.08, 4.16],
    ];
    // x1 − x2 is negative on every zero count and 0 on every positive one: a recession direction.
    const separated = [
      [0, -1, 2],
      [7e-144, 1, 1],
      [2e-144, 3, 3],
      [0, 0, 5],
    ];
    [parallel, separated].forEach((rows) => FORMULAS.forEach((formula) => assert.equal(cellsOf(formula, rows)[0]?.[0], "#NUM!", formula)));
  });
});

describe("zeroRetryEligible", () => {
  const ys = [0, 7e-144, 2e-144];
  const design = [
    [-0.24, 0.69, 2.08],
    [2.84, 2.75, 1.09],
  ];

  it("takes two columns without a constant, counts lost beside 1 and positive rows spanning the columns", () => {
    assert.equal(zeroRetryEligible(ys, design), true);
    assert.equal(zeroRetryEligible(ys, [...design, [1, 1, 1]]), false);
    assert.equal(zeroRetryEligible(ys, [design[0] ?? [], [1, 1, 1]]), false);
    assert.equal(zeroRetryEligible([0, 7e-144, 1], design), false);
    // 1 + 2^-53 rounds back to 1 (ties to even); 1 + 2^-52 does not.
    assert.equal(zeroRetryEligible([0, 7e-144, 2 ** -52], design), false);
    assert.equal(zeroRetryEligible([0, 7e-144, 2 ** -53], design), true);
    assert.equal(zeroRetryEligible([0, 0, 0], design), false);
    assert.equal(zeroRetryEligible([0, -7e-144, 2e-144], design), false);
    assert.equal(zeroRetryEligible([0, Number.NaN, 2e-144], design), false);
    assert.equal(zeroRetryEligible(ys, [design[0] ?? [], [2.84, Infinity, 1.09]]), false);
    assert.equal(zeroRetryEligible([], [[], []]), false);
    assert.equal(zeroRetryEligible(ys, [design[0] ?? []]), false);
  });
});

// 0.1·NEAR_NINE_TENTHS and 0.3·0.3 round to the same double, but the doubles' exact products differ.
const NEAR_NINE_TENTHS = 0.8999999999999999;
const CROSS_CASES: [number, number, number, number, boolean][] = [
  [0.1, 0.3, 0.3, NEAR_NINE_TENTHS, true],
  [0.1, 0.3, 0.2, 0.6, false],
  [2, 3, 4, 6, false],
  [1e200, 1e200, 1e200, 1e200, false],
  [1e200, 1e200, 1e200, 1e200 * (1 + Number.EPSILON), true],
  [5e-324, 5e-324, 5e-324, 1e-323, true],
  [0, 0, 0, 0, false],
  [-0, 1, 0, 1, false],
];
// Positive counts' rows as [x1, x2] pairs, with whether they span both columns.
const SPAN_CASES: [number[][], boolean][] = [
  [
    [
      [0.1, 0.3],
      [0.3, NEAR_NINE_TENTHS],
    ],
    true,
  ],
  [
    [
      [0, 0],
      [1, 0],
    ],
    false,
  ],
  [
    [
      [0, 0],
      [0, 0],
    ],
    false,
  ],
  [
    [
      [0, 1],
      [1, 0],
    ],
    true,
  ],
];

describe("crossNonzero and positiveRowsSpan", () => {
  it("read a·d − b·c exactly, through products that round, overflow or underflow", () => {
    assert.equal(0.1 * NEAR_NINE_TENTHS === 0.3 * 0.3, true);
    CROSS_CASES.forEach(([a, b, c, d, nonzero]) => assert.equal(crossNonzero(a, b, c, d), nonzero, `${a} ${b} ${c} ${d}`));
  });

  it("span the columns only where some positive row is not parallel to the first nonzero one, zero counts aside", () => {
    SPAN_CASES.forEach(([rows, spans]) => {
      const design = [rows.map(([x1 = 0]) => x1), rows.map(([, x2 = 0]) => x2)];
      assert.equal(
        positiveRowsSpan(
          rows.map(() => 1e-200),
          design,
        ),
        spans,
        JSON.stringify(rows),
      );
      assert.equal(
        positiveRowsSpan(
          [0, ...rows.map(() => 1e-200)],
          design.map((column) => [1, ...column]),
        ),
        spans,
        `beside a zero count: ${JSON.stringify(rows)}`,
      );
    });
  });
});
