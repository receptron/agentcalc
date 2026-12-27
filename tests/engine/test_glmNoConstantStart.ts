// GLM's start without a constant column: the columns' least-squares fit to the constant predictor, taken for
// concave fits only and only where every point on its path is clearly inside the range.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { positiveStart, type ProgramSolver, signedStart } from "../../src/engine/functions/glm-positive-start-math.ts";
import { solveLinearProgram } from "../../src/engine/functions/linear-program-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

const COEFFICIENT_COLUMN = 1;
const SE_COLUMN = 2;
const EDGE_SCALES = [1e-12, 1e-3, 1, 1e3, 1e12, 3, 7, -2];
// Each scaled fit is a few roundings and IRLS's settling from the unit one.
const RELATIVE_TOLERANCE = 1e-9;
// A binomial identity fit without a constant whose first step puts a mean exactly on 0: its maximum is (1/(8s), 1/4).
const NO_CONSTANT_OUTCOMES = [1, 0, 1, 0];
const NO_CONSTANT_X = [1, 0, 0, 3];
const NO_CONSTANT_OTHER = [0, 1, 1, 1];
// Codex's no-constant identity fits from a projected start, as (x scaled by s, z) rows, and (s·slope, z coefficient).
// 1 + 16/7 is a unit where the first halving's midpoint rounds onto the edge.
const PROJECTED_START_SCALES = [1, 3, 11, 1 + 16 / 7];
const PROJECTED_START_TOLERANCE = 1e-12;
const PROJECTED_START_CASES = [
  {
    formula: '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)',
    rows: (s: number) => [
      [1, s, 5],
      [0, 0, 1],
      [1, 0, 1],
      [0, 4.5 * s, 23.5],
    ],
    expected: [-7 / 6, 1 / 4],
  },
  {
    formula: '=GLM(A1:A4,B1:C4,"poisson","identity",FALSE)',
    rows: (s: number) => [
      [1, s, 0],
      [0, 0, 1],
      [1, 0, 1],
      [0, 3 * s, 1],
    ],
    expected: [1 / 4, 1 / 3],
  },
  {
    formula: '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE,,,D1:D4)',
    rows: (s: number) => [
      [2, s, 0, 2],
      [1, 0, 1, 1],
      [1, 0, 1, 1],
      [0, 3 * s, 2, 2],
    ],
    expected: [1 / 9, 1 / 6],
  },
];
// Codex's other column, whose projected first mean sits within rounding of the margin before the columns are normalized.
const NEAR_MARGIN_OTHER = [0, 1, 1, 1.9999997615814593];
const PROPORTIONAL_SCALES = [1, 3];
// The projected start's slope is 0 in real arithmetic, so the first row's mean is on the range's edge.
const ON_EDGE_OTHER = [0, 1, 1, 2];
// Units where the projected start lies on the edge, and others where it does not (#681).
const ON_EDGE_SCALES = [1, 2, 3, 4, 7, 21, 0.5, -1, -2, 1e-6, 1e300, 1e6, 1e-300];
// The on-edge fit's maximum, as (s·slope, z coefficient): (√2/12, (2 − √2)/4).
const ON_EDGE_EXPECTED = [Math.SQRT2 / 12, (2 - Math.SQRT2) / 4];
const ON_EDGE_ROWS = (scale: number): number[][] => NO_CONSTANT_OUTCOMES.map((y, row) => [y, scale * (NO_CONSTANT_X[row] ?? 0), ON_EDGE_OTHER[row] ?? 0]);
// Rows whose maximum is on the range's edge (no success where x is), and rows no coefficients make all positive.
const EDGE_MAXIMUM_ROWS = [
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 3, 2],
];
// The Poisson identity fit on the same rows: each score is 1/coefficient − 4, so both are a quarter.
const POISSON_ON_EDGE = 1 / 4;
// Codex's rows (successes, x, z, trials) whose third row's terms are tiny: a start clears the margin only with balanced
// coefficients, and fits where it does.
// The first clears the margin by a factor of only 1 + 5e-7 at coefficients of a half.
const NARROW_ROW_SIZES = [(2 ** -26 * (1 + 5e-7)) / 1.5, 1e-8, 1.1e-8, 1.3e-8];
// A row so small no coefficients make its mean clear the margin: still #NUM!.
const TOO_NARROW_ROW_SIZE = 1e-9;
const narrowRows = (size: number): number[][] => [
  [5, 1, 0, 10],
  [5, 0, 1, 10],
  [0, size, size / 2, 10],
  [160, 0, 0.5, 200],
];
// Narrow rows whose third row's z entry is negative: no shared sign, so only the program finds a start.
const MIXED_SIGN_ROWS = [
  [1e-3, -2.5e-4],
  [0.1, -0.02],
].map(([x = 0, z = 0]) => [
  [5, 1, 0, 10],
  [5, 0, 1, 10],
  [0, x, z, 10],
  [160, 0, 0.5, 200],
]);
// The narrow fits differ only through the third row's tiny terms.
const NARROW_TOLERANCE = 1e-6;
// #681's rows beside further columns, each with one success and one failure on its own unit vector.
const WIDE_COLUMNS = 10;
const wideRows = (): number[][] => {
  const further = WIDE_COLUMNS - 2;
  const padded = ON_EDGE_ROWS(1).map((row) => [...row, ...Array.from({ length: further }, () => 0)]);
  const unitRows = Array.from({ length: further }, (_, k) => [1, 0].map((y) => [y, 0, 0, ...Array.from({ length: further }, (_, j) => (j === k ? 1 : 0))]));
  return [...padded, ...unitRows.flat()];
};
// Rows enough that the program's tableau passes its cap.
const TALL_ROWS = 2000;
// #681's rows with counts far past 1: the Poisson start must sit at the counts' scale, not at a mean of a half.
const LARGE_COUNT = 2 ** 80;
const OPPOSITE_ROWS = [
  [1, 1],
  [0, -1],
];
// Codex's fits where IRLS from a projected start settles on a local optimum below the best.
const NOT_CONCAVE_FITS = [
  {
    formula: '=GLM(A2:A6,B2:C6,"negativebinomial","identity",FALSE,TRUE,,10)',
    rows: [
      ["y", "x", "z"],
      [0, 1, 0],
      [1, -1, 3],
      [20, 2, 2],
      [1, -1, 1],
      [10, 1, 1],
    ],
  },
  {
    formula: '=GLM(A1:A5,B1:C5,"gamma","identity",FALSE)',
    rows: [
      [1, 10, 5],
      [1, -1, 1],
      [1, -1, 2],
      [100, 10, 3],
      [500, 0, 1],
    ],
  },
  {
    formula: '=GLM(A1:A4,B1:C4,"gaussian","inverse",FALSE)',
    rows: [
      [0, -2, 1],
      [0, -2, -3],
      [2, 1, -1],
      [6, 0, -3],
    ],
  },
];
const NO_CONSTANT_SLOPE = 1 / 8;
const NO_CONSTANT_OTHER_COEFFICIENT = 1 / 4;
const NO_CONSTANT_SCALES = [2, 4, 0.5];

const numberAt = (table: CellValue[][], row: number, column: number): number => {
  const value = table[row]?.[column];
  assert.equal(typeof value, "number", JSON.stringify(table[0]));
  return Number(value);
};
const isNear = (value: number, reference: number, tolerance = RELATIVE_TOLERANCE): boolean => Math.abs(value - reference) <= tolerance * Math.abs(reference);

describe("GLM's start without a constant column, where it fits", () => {
  it("starts a binomial identity fit without a constant inside the range, so it fits in any units", () => {
    const formula = '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)';
    [...EDGE_SCALES, ...NO_CONSTANT_SCALES].forEach((scale) => {
      const table = spilledBeside(
        formula,
        NO_CONSTANT_OUTCOMES.map((y, row) => [y, scale * (NO_CONSTANT_X[row] ?? 0), NO_CONSTANT_OTHER[row] ?? 0]),
      );
      const [slope, other] = [numberAt(table, 1, COEFFICIENT_COLUMN) * scale, numberAt(table, 2, COEFFICIENT_COLUMN)];
      assert.ok(isNear(slope, NO_CONSTANT_SLOPE) && isNear(other, NO_CONSTANT_OTHER_COEFFICIENT), `at ${scale}: ${slope}, ${other}`);
    });
  });
});

describe("GLM's start without a constant column, taken only where clearly inside", () => {
  it("fits Codex's no-constant identity cases the same in every unit", () => {
    PROJECTED_START_CASES.forEach(({ formula, rows, expected }) =>
      PROJECTED_START_SCALES.forEach((scale) => {
        const table = spilledBeside(formula, rows(scale));
        const answers = [numberAt(table, 1, COEFFICIENT_COLUMN) * scale, numberAt(table, 2, COEFFICIENT_COLUMN)];
        assert.ok(
          answers.every((answer, at) => isNear(answer, expected[at] ?? 0, PROJECTED_START_TOLERANCE)),
          `${formula} at ${scale}: ${answers}`,
        );
      }),
    );
  });
});

describe("GLM's projected start judged in each column's own units", () => {
  it("gives one verdict where the projected mean lies near the margin", () => {
    const formula = '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)';
    const answers = PROPORTIONAL_SCALES.map((scale) => {
      const rows = NO_CONSTANT_OUTCOMES.map((y, row) => [y, scale * (NO_CONSTANT_X[row] ?? 0), NEAR_MARGIN_OTHER[row] ?? 0]);
      const table = spilledBeside(formula, rows);
      return [table[1]?.[1], table[2]?.[1]].map((value, at) => (typeof value === "number" && at === 0 ? value * scale : value));
    });
    const [first] = answers;
    answers.forEach((answer) =>
      assert.ok(
        answer.every((value, at) => typeof value === "number" && isNear(value, Number(first?.[at]))),
        JSON.stringify(answers),
      ),
    );
  });
});

describe("GLM's start without a constant column, where it is not taken", () => {
  it("keeps refusing a fit whose maximum is on the edge, or with no coefficients making every mean positive", () => {
    assert.equal(spilledBeside('=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)', EDGE_MAXIMUM_ROWS)[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=GLM(A1:A2,B1:B2,"binomial","identity",FALSE)', OPPOSITE_ROWS)[0]?.[0], "#NUM!");
  });

  it("keeps refusing a fit without a constant whose log-likelihood is not concave", () => {
    NOT_CONCAVE_FITS.forEach(({ formula, rows }) => assert.equal(spilledBeside(formula, rows)[0]?.[0], "#NUM!", formula));
  });
});

const assertNear = (value: number, reference: number, tolerance: number, label: string): void =>
  assert.ok(isNear(value, reference, tolerance), `${label}: ${value} vs ${reference}`);

describe("GLM's start without a constant column where the projected start lies on the range's edge", () => {
  const formula = '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)';
  const fitAt = (scale: number): CellValue[][] => spilledBeside(formula, ON_EDGE_ROWS(scale));
  const unitFit = fitAt(1);

  it("fits the maximum in every unit, from a start with every mean positive", () => {
    ON_EDGE_SCALES.forEach((scale) => {
      const table = fitAt(scale);
      const answers = [table[1]?.[COEFFICIENT_COLUMN], table[2]?.[COEFFICIENT_COLUMN]].map(Number);
      const inUnits = [(answers[0] ?? Number.NaN) * scale, answers[1] ?? Number.NaN];
      inUnits.forEach((value, at) => assertNear(value, ON_EDGE_EXPECTED[at] ?? Number.NaN, PROJECTED_START_TOLERANCE, `scale ${scale}`));
    });
  });

  it("gives the unit fit's standard errors in every unit", () => {
    const unitErrors = [unitFit[1]?.[SE_COLUMN], unitFit[2]?.[SE_COLUMN]].map(Number);
    ON_EDGE_SCALES.forEach((scale) => {
      const table = fitAt(scale);
      const errors = [Number(table[1]?.[SE_COLUMN]) * Math.abs(scale), Number(table[2]?.[SE_COLUMN])];
      errors.forEach((value, at) => assertNear(value, unitErrors[at] ?? Number.NaN, PROJECTED_START_TOLERANCE, `scale ${scale}`));
    });
  });

  it("fits where only balanced coefficients clear the margin beside a row of tiny terms", () => {
    const fits = NARROW_ROW_SIZES.map((size) => spilledBeside('=GLM(A1:A4,B1:C4,"binomial","identity",FALSE,,,D1:D4)', narrowRows(size)));
    const coefficients = fits.map((table) => [table[1]?.[COEFFICIENT_COLUMN], table[2]?.[COEFFICIENT_COLUMN]].map(Number));
    coefficients
      .slice(1)
      .forEach((pair, size) => pair.forEach((value, at) => assertNear(value, coefficients[0]?.[at] ?? Number.NaN, NARROW_TOLERANCE, `narrow ${size}`)));
  });

  it("fits a wide design, each further column's own rows splitting evenly", () => {
    const table = spilledBeside('=GLM(A1:A20,B1:K20,"binomial","identity",FALSE)', wideRows());
    const coefficients = table.slice(1, WIDE_COLUMNS + 1).map((row) => Number(row[COEFFICIENT_COLUMN]));
    assert.equal(coefficients.length, WIDE_COLUMNS);
    const expected = [...ON_EDGE_EXPECTED, ...Array.from({ length: WIDE_COLUMNS - ON_EDGE_EXPECTED.length }, () => 1 / 2)];
    coefficients.forEach((value, at) => assertNear(value, expected[at] ?? Number.NaN, PROJECTED_START_TOLERANCE, `column ${at}`));
  });

  it("fits a Poisson identity fit with counts far past 1 from a start at their scale", () => {
    const rows = ON_EDGE_ROWS(1).map(([y = 0, x = 0, z = 0]) => [y * LARGE_COUNT, x, z]);
    const table = spilledBeside('=GLM(A1:A4,B1:C4,"poisson","identity",FALSE)', rows);
    [table[1]?.[COEFFICIENT_COLUMN], table[2]?.[COEFFICIENT_COLUMN]].forEach((value) =>
      assertNear(Number(value), POISSON_ON_EDGE * LARGE_COUNT, PROJECTED_START_TOLERANCE, "large counts"),
    );
  });

  it("fits a Poisson identity fit whose projected start is on the edge", () => {
    const rows = ON_EDGE_ROWS(1).map(([y = 0, x = 0, z = 0]) => [y, x, z]);
    const table = spilledBeside('=GLM(A1:A4,B1:C4,"poisson","identity",FALSE)', rows);
    [table[1]?.[COEFFICIENT_COLUMN], table[2]?.[COEFFICIENT_COLUMN]].forEach((value) =>
      assertNear(Number(value), POISSON_ON_EDGE, PROJECTED_START_TOLERANCE, "poisson"),
    );
  });
});

describe("GLM's start without a constant column beside a row of tiny terms", () => {
  it("fits narrow rows with a column of mixed signs, whose start only the largest-margin program finds", () => {
    MIXED_SIGN_ROWS.forEach((rows) => {
      const table = spilledBeside('=GLM(A1:A4,B1:C4,"binomial","identity",FALSE,,,D1:D4)', rows);
      assert.equal(typeof table[1]?.[COEFFICIENT_COLUMN], "number", JSON.stringify(table[0]));
      const design = [rows.map((row) => row[1] ?? 0), rows.map((row) => row[2] ?? 0)];
      assert.equal(signedStart(design, 1 / 2), null);
      assert.ok(positiveStart(design, 1 / 2) !== null);
    });
  });

  it("keeps refusing where no coefficients clear the margin beside a row of tiny terms", () => {
    const table = spilledBeside('=GLM(A1:A4,B1:C4,"binomial","identity",FALSE,,,D1:D4)', narrowRows(TOO_NARROW_ROW_SIZE));
    assert.equal(table[0]?.[0], "#NUM!");
  });
});

describe("positiveStart", () => {
  const meansOf = (design: number[][], beta: readonly number[]): number[] =>
    (design[0] ?? []).map((_, row) => design.reduce((total, column, j) => total + (column[row] ?? 0) * (beta[j] ?? 0), 0));

  it("makes every mean positive with the largest a half, in any column units", () => {
    [1, 1e-300, 1e300, -3].forEach((scale) => {
      const design = [NO_CONSTANT_X.map((x) => x * scale), ON_EDGE_OTHER];
      const start = positiveStart(design, 1 / 2);
      assert.ok(start !== null);
      const means = meansOf(design, start);
      assert.ok(means.every((mean) => mean > 0) && isNear(Math.max(...means), 1 / 2, PROJECTED_START_TOLERANCE), `scale ${scale}: ${means}`);
    });
  });

  it("is null where no coefficients make every mean positive", () => {
    [
      [[1, -1]],
      [[1, 0]],
      [[0, 0]],
      [
        [1, 2, 0],
        [0, 0, 0],
      ],
    ].forEach((design) => assert.equal(positiveStart(design, 1 / 2), null, JSON.stringify(design)));
  });

  it("is null where the coefficients would not map back to finite ones", () => {
    assert.equal(
      positiveStart(
        [
          [1e-310, 0],
          [0, 1],
        ],
        1 / 2,
      ),
      null,
    );
  });

  it("finds positive means where a column's largest entry is far above its others", () => {
    const design = [
      [1e308, 0, 0],
      [0, 1, 1e-6],
    ];
    const start = positiveStart(design, 1e-12);
    assert.ok(start !== null && meansOf(design, start).every((mean) => mean > 0), JSON.stringify(start));
  });

  it("never builds the program where its tableau would pass its cap, and builds it below", () => {
    const calls: number[] = [];
    const counting: ProgramSolver = (spec) => {
      calls.push(spec.inequalities.coefficients.length);
      return solveLinearProgram(spec);
    };
    const mixed = (rows: number): number[][] => Array.from({ length: 2 }, (_, j) => Array.from({ length: rows }, (_, row) => (row % 2 === j ? 1 : -1 / 2)));
    assert.equal(positiveStart(mixed(TALL_ROWS), 1 / 2, counting), null);
    assert.deepEqual(calls, []);
    assert.ok(positiveStart(mixed(2), 1 / 2, counting) !== null);
    assert.equal(calls.length, 1);
  });

  it("is null without rows or columns", () => {
    assert.equal(positiveStart([], 1 / 2), null);
    assert.equal(positiveStart([[]], 1 / 2), null);
  });
});

describe("signedStart", () => {
  it("makes every mean positive where every column shares a sign, and is null where one does not", () => {
    const start = signedStart(
      [
        [-2, 0, -1],
        [0, 3, 1],
      ],
      1 / 2,
    );
    assert.ok(start !== null && (start[0] ?? 0) < 0 && (start[1] ?? 0) > 0);
    assert.equal(signedStart([[1, -1, 0]], 1 / 2), null);
  });
});
