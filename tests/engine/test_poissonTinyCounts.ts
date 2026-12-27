/**
 * POISSON.REG and GLM's Poisson log fit without a constant over counts far below 1 (#720): where the usual start fails,
 * a fit the positive counts' rows identify is retried from coefficients of 0, and matches
 * tests/tools/generate_poisson_tiny_counts_reference.py's maximum in every unit of x.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { crossNonzero, inflationBound, positiveRowsSpan, zeroRetryEligible } from "../../src/engine/functions/glm-zero-retry-math.ts";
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
    // Every row parallel: the design itself is rank deficient.
    const deficient = parallel.map(([y = 0, x1 = 0]) => [y, x1, 2 * x1]);
    [parallel, separated, deficient].forEach((rows) => FORMULAS.forEach((formula) => assert.equal(cellsOf(formula, rows)[0]?.[0], "#NUM!", formula)));
  });

  it("does not retry a fit whose positive counts are below the normal doubles", () => {
    // By symmetry u + u² = 2^-1074 with u = e^β: the rounded means settle at a coefficient a quarter off the maximum.
    const rows = [
      [Number.MIN_VALUE, 1, 0],
      [Number.MIN_VALUE, 0, 1],
      [0, 1, 1],
    ];
    FORMULAS.forEach((formula) => assert.equal(cellsOf(formula, rows)[0]?.[0], "#NUM!", formula));
  });

  it("answers a retried fit near LOGIT's inflation limit in no unit of x, rather than in some", () => {
    const rows = [
      [0, -0.24, -0.23998101081995998],
      [7e-144, 0.69, 0.6900183874102499],
      [2e-144, 2.08, 2.08000728810079],
    ];
    SCALES.forEach((scale) =>
      FORMULAS.forEach((formula) => assert.equal(cellsOf(formula, scaledRows(rows, scale))[0]?.[0], "#NUM!", `${formula} at ${scale}`)),
    );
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
    // A mean's rounding below the normal doubles is as large as a subnormal count.
    assert.equal(zeroRetryEligible([0, 7e-144, 2 ** -1022], design), true);
    assert.equal(zeroRetryEligible([0, 7e-144, 2 ** -1023], design), false);
    assert.equal(zeroRetryEligible([0, 7e-144, Number.MIN_VALUE], design), false);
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

describe("inflationBound", () => {
  const INFLATION_ROOM = 1e-12;

  it("bounds the two columns' variance inflation from above, in any units of the columns and weights", () => {
    const orthogonal = inflationBound(
      [
        [1, 0],
        [0, 1],
      ],
      [0, 0],
    );
    assert.ok(orthogonal >= 1 && orthogonal <= 1 + INFLATION_ROOM, String(orthogonal));
    // Columns at 45°: ac/(ac − b²) = 2.
    const tilted = [
      [1, 1],
      [0, 1],
    ];
    [1, 2 ** 600, 3e-200].forEach((unit) => {
      const bound = inflationBound(
        tilted.map((column) => column.map((x) => x * unit)),
        [-700, -700],
      );
      assert.ok(bound >= 2 && bound <= 2 * (1 + INFLATION_ROOM), `${unit}: ${bound}`);
    });
  });

  it("is Infinity where the columns are parallel, a predictor is not finite or the design has other than two columns", () => {
    assert.equal(
      inflationBound(
        [
          [1, 2],
          [2, 4],
        ],
        [0, 0],
      ),
      Infinity,
    );
    assert.equal(
      inflationBound(
        [
          [1, 0],
          [0, 1],
        ],
        [0, Number.NaN],
      ),
      Infinity,
    );
    assert.equal(inflationBound([[1, 0]], [0, 0]), Infinity);
  });
});

// The share of a nearly parallel pair's inflation its rounding margin adds: the determinant's own roundings alone add
// less than the least, its entries' roundings with them more, and neither more than the most.
const LEAST_MARGIN = 5e-4;
const MOST_MARGIN = 2e-3;

describe("inflationBound's margin", () => {
  it("stays above a nearly parallel pair's exact inflation by the rounding its information could carry", () => {
    // Rows (1, 1) and (1, 1 + d): every entry and ac − b² = d² are exact, so ac/d² is the inflation itself.
    const gap = 2 ** -17;
    const exact = (2 * (1 + (1 + gap) ** 2)) / gap ** 2;
    const bound = inflationBound(
      [
        [1, 1],
        [1, 1 + gap],
      ],
      [0, 0],
    );
    assert.ok(bound > exact * (1 + LEAST_MARGIN) && bound < exact * (1 + MOST_MARGIN), `${bound} beside ${exact}`);
  });
});
