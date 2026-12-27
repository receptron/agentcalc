// GLM's start without a constant column: the columns' least-squares fit to the constant predictor, taken for
// concave fits only and only where every point on its path is clearly inside the range.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { type FreeSolver, orientedStart, positiveStart, type ProgramSolver, signedStart } from "../../src/engine/functions/glm-positive-start-math.ts";
import { LINEAR_WORK_BUDGET } from "../../src/engine/functions/linear-program-math.ts";
import { solveLinear, type LinearProgram } from "../../src/engine/functions/simplex-math.ts";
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
// Rows enough that the whole program's tableau passes its cap.
const TALL_ROWS = 2000;
// The simplex's tableau cap the start's programs keep within.
const MOST_TABLEAU_CELLS = 2 ** 22;
// Codex's design whose programs together would spend past one budget, each solve's own budget being fresh.
const BUDGET_COLUMNS = 256;
const BUDGET_ROWS = 800;
// Codex's designs whose oriented program's rounded point leaves a mean at or below the margin.
const ROUNDED_POINT_CASES = 7;
// Codex's design whose raised point maps back finite but rounds its first mean past the margin, the found point not.
const RAISE_ROUNDING_DESIGN = [
  [1e308, 0, 0],
  [0, 1, 1.490116119384766e-8],
];
const RAISE_ROUNDING_MEAN = 1e-5;
// Codex's design whose decisive gain in t's own units is about 5e-10, below the simplex's tolerance of 1e-9.
const BELOW_TOLERANCE_DESIGN = [
  [1.46e-8, 1, 0, 0.5],
  [5e-10, 0, 1, -0.1],
];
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
const meansOf = (design: readonly (readonly number[])[], beta: readonly number[]): number[] =>
  (design[0] ?? []).map((_, row) => design.reduce((total, column, j) => total + (column[row] ?? 0) * (beta[j] ?? 0), 0));
/** The cells of the simplex's tableau for a program, as the start counts them. */
const cellsOf = (program: LinearProgram): number => (program.rows.length + 1) * (program.objective.length + 2 * program.rows.length + 1);
/** A solver that records each program's cells and counts each pivot as them. */
const tracking = (): { solve: ProgramSolver; cells: number[]; spent: { steps: number } } => {
  const cells: number[] = [];
  const spent = { steps: 0 };
  const solve: ProgramSolver = (program, stopped) => {
    cells.push(cellsOf(program));
    return solveLinear(program, () => ((spent.steps += cellsOf(program)), stopped()));
  };
  return { solve, cells, spent };
};
/** Whether every mean at beta clears GLM's start margin, √ε of the largest row's terms, on both sides of (0, 1). */
const clearsMargin = (design: readonly (readonly number[])[], beta: readonly number[]): boolean => {
  const terms = (design[0] ?? []).map((_, row) => design.reduce((total, column, j) => total + Math.abs((column[row] ?? 0) * (beta[j] ?? 0)), 0));
  const margin = Math.sqrt(Number.EPSILON) * Math.max(...terms);
  return meansOf(design, beta).every((mean) => mean > margin && 1 - mean > margin);
};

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

// A small mixed-sign design both programs clear, and the free program's start for it, bit for bit.
const BOTH_CLEAR_DESIGN = [
  [1, 0, 1, 0],
  [0, 1, -1, 1],
];
const FREE_START = [0.5, 0.24999999999999994];
// The most rows of `mixed` whose free tableau fits its cap; one more passes it.
const FREE_CAP_ROWS = 720;
const refusing: ProgramSolver = () => {
  throw new Error("the oriented program ran");
};
const infeasible: ProgramSolver = () => ({ kind: "infeasible" });
/** A free solver that counts its calls and finds nothing, so each design falls through to the oriented one. */
const countingFree = (): { solveFree: FreeSolver; calls: number[] } => {
  const calls: number[] = [];
  return { solveFree: (rows) => (calls.push(rows.length), null), calls };
};
const mixed = (rows: number): number[][] => Array.from({ length: 2 }, (_, j) => Array.from({ length: rows }, (_, row) => (row % 2 === j ? 1 : -1 / 2)));

describe("positiveStart", () => {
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

  it("is null without rows or columns", () => {
    assert.equal(positiveStart([], 1 / 2), null);
    assert.equal(positiveStart([[]], 1 / 2), null);
  });
});

describe("orientedStart, the search where the free program's start does not clear the margin", () => {
  it("raises a column the margin does not need, so its coefficient does not underflow", () => {
    const design = [
      [1e308, 0, 0],
      [0, 1, 1e-6],
    ];
    const start = orientedStart(design, 1e-12);
    assert.ok(start !== null && meansOf(design, start).every((mean) => mean > 0), JSON.stringify(start));
  });

  it("keeps the found point where raising a column far below its largest entry would map back past the doubles", () => {
    const design = [
      [1e-309, 0, 0],
      [0, 1, 1e-6],
    ];
    const start = orientedStart(design, 1 / 2);
    assert.ok(start !== null && start.every(Number.isFinite) && meansOf(design, start).every((mean) => mean > 0), JSON.stringify(start));
  });

  it("takes the found point where only it clears the margin once mapped back", () => {
    const start = orientedStart(RAISE_ROUNDING_DESIGN, RAISE_ROUNDING_MEAN);
    assert.ok(start !== null && clearsMargin(RAISE_ROUNDING_DESIGN, start), JSON.stringify(start));
  });

  it("reaches a start clearing the margin where its last gain is below the simplex's tolerance in t's own units", () => {
    const start = orientedStart(BELOW_TOLERANCE_DESIGN, 1 / 2);
    assert.ok(start !== null && clearsMargin(BELOW_TOLERANCE_DESIGN, start), JSON.stringify(start));
  });
});

describe("positiveStart's order: the free program, then the oriented one", () => {
  it("takes the free program's start where it clears, without running the oriented program", () => {
    assert.deepEqual(positiveStart(BOTH_CLEAR_DESIGN, 1 / 2, refusing), FREE_START);
  });

  it("runs the free program once, then the oriented program where the free one finds nothing", () => {
    const { solveFree, calls } = countingFree();
    const start = positiveStart(BOTH_CLEAR_DESIGN, 1 / 2, solveLinear, solveFree);
    assert.deepEqual(calls, [BOTH_CLEAR_DESIGN[0].length]);
    assert.ok(start !== null && clearsMargin(BOTH_CLEAR_DESIGN, start), JSON.stringify(start));
  });

  it("runs the free program up to its tableau's cap and not past it", () => {
    const { solveFree, calls } = countingFree();
    [FREE_CAP_ROWS, FREE_CAP_ROWS + 1].forEach((rows) => positiveStart(mixed(rows), 1 / 2, infeasible, solveFree));
    assert.deepEqual(calls, [FREE_CAP_ROWS]);
  });
});

describe("positiveStart on a design too tall for one program", () => {
  it("never builds a program whose tableau passes its cap, and still finds a start for a tall design", () => {
    const { solve, cells } = tracking();
    const design = mixed(TALL_ROWS);
    const start = orientedStart(design, 1 / 2, solve);
    assert.ok(start !== null && meansOf(design, start).every((mean) => mean > 0), JSON.stringify(start));
    assert.ok(cells.length > 0 && cells.every((count) => count <= MOST_TABLEAU_CELLS), JSON.stringify(cells));
  });

  it("spends at most one budget across its search's programs, a pivot past it at most", () => {
    const { solve, cells, spent } = tracking();
    const design = Array.from({ length: BUDGET_COLUMNS }, (_, j) => Array.from({ length: BUDGET_ROWS }, (_, row) => Number(row % BUDGET_COLUMNS === j)));
    orientedStart(design, 1 / 2, solve);
    assert.ok(cells.length > 1 && spent.steps <= LINEAR_WORK_BUDGET + Math.max(...cells), `${spent.steps} over ${cells.length} programs`);
  });

  it("is null for a tall design whose last rows no coefficients keep positive together", () => {
    const design = mixed(TALL_ROWS).map((column, j) => [...column, j === 0 ? 1 : 0, j === 0 ? -1 : 0]);
    assert.equal(positiveStart(design, 1 / 2), null);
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

// Binomial identity fits without a constant whose only starts are narrow (tests/tools/generate_glm_identity_start_reference.py):
// rows (successes, x, z, trials).
interface StartCase {
  name: string;
  rows: number[][];
  coefficients: number[];
  standardErrors: number[];
}
const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const isStartCase = (value: unknown): value is StartCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "name") === "string" &&
  ["coefficients", "standardErrors"].every((key) => isNumberList(Reflect.get(value, key))) &&
  Array.isArray(Reflect.get(value, "rows"));
const startCase = (name: string): StartCase => {
  const found = referenceCases("glm-identity-start-reference.json", isStartCase).find((entry) => entry.name === name);
  assert.ok(found !== undefined, name);
  return found;
};
// The generator's start: its means clear GLM's margin, √ε of the largest row's terms, by far more than rounding.
const WITNESS = [1 / 2, 1 / 10];
// (x, z) unit pairs the narrow fit is answered in.
const START_SCALES = [
  [1, 1],
  [1e-6, 1],
  [1, 1e6],
  [-2, 3],
  [1e150, 1e-150],
];
// Each narrow fit settles to its maximum; its third row's terms leave a few digits to IRLS's stopping rule.
const START_TOLERANCE = 1e-9;
// Columns beside the narrow rows' two, each with five successes in ten trials on its own row, so each coefficient is ½.
const FURTHER_COLUMNS = 98;
// Cell updates the wide design's start may spend: its program fits in about a tenth of the solver's budget.
const WIDE_START_STEPS = 25_000_000;
const designOf = (rows: readonly (readonly number[])[], width: number): number[][] =>
  Array.from({ length: width }, (_, j) => rows.map((row) => row[j + 1] ?? 0));
const columnName = (index: number): string => (index >= 26 ? columnName(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));
const glmOver = (rows: readonly number[][], width: number): CellValue[][] => {
  const [last, trials, count] = [columnName(width), columnName(width + 1), rows.length];
  return spilledBeside(
    `=GLM(A1:A${count},B1:${last}${count},"binomial","identity",FALSE,,,${trials}1:${trials}${count})`,
    rows.map((row) => [...row]),
  );
};
const scaledRows = (rows: readonly number[][], [sx = 1, sz = 1]: readonly number[]): number[][] =>
  rows.map(([s = 0, x = 0, z = 0, trials = 0]) => [s, x * sx, z * sz, trials]);

describe("GLM's identity start where only a narrow start clears the margin", () => {
  it("has a start clearing the margin in every case, so #NUM! there would be the start's miss", () => {
    ["narrow", "tall"].forEach((name) => assert.ok(clearsMargin(designOf(startCase(name).rows, 2), WITNESS), name));
  });

  it("fits the narrow rows as mpmath does, in any units", () => {
    const { rows, coefficients, standardErrors } = startCase("narrow");
    START_SCALES.forEach((scales) => {
      const table = glmOver(scaledRows(rows, scales), 2);
      [0, 1].forEach((k) => {
        const unit = scales[k] ?? 1;
        assertNear(numberAt(table, k + 1, COEFFICIENT_COLUMN) * unit, coefficients[k] ?? Number.NaN, START_TOLERANCE, `coef ${k} at ${scales}`);
        assertNear(numberAt(table, k + 1, SE_COLUMN) * Math.abs(unit), standardErrors[k] ?? Number.NaN, START_TOLERANCE, `se ${k} at ${scales}`);
      });
    });
  });

  it("fits the narrow rows beside many further columns, the start within a bounded work", () => {
    const { rows, coefficients } = startCase("narrow");
    const padded = rows.map(([s = 0, x = 0, z = 0, trials = 0]) => [s, x, z, ...Array.from({ length: FURTHER_COLUMNS }, () => 0), trials]);
    const own = Array.from({ length: FURTHER_COLUMNS }, (_, k) => [5, 0, 0, ...Array.from({ length: FURTHER_COLUMNS }, (_, j) => (j === k ? 1 : 0)), 10]);
    const wide = [...padded, ...own];
    const width = 2 + FURTHER_COLUMNS;
    const table = glmOver(wide, width);
    const expected = [...coefficients, ...Array.from({ length: FURTHER_COLUMNS }, () => 1 / 2)];
    expected.forEach((value, k) => assertNear(numberAt(table, k + 1, COEFFICIENT_COLUMN), value, START_TOLERANCE, `column ${k}`));
    const { solve, spent } = tracking();
    assert.ok(orientedStart(designOf(wide, width), 1 / 2, solve) !== null);
    assert.ok(spent.steps > 0 && spent.steps <= WIDE_START_STEPS, String(spent.steps));
  });

  it("fits Codex's rows whose oriented program's rounded point misses the margin, as main did", () => {
    ["missed-tolerance-1", "missed-tolerance-2", ...Array.from({ length: ROUNDED_POINT_CASES }, (_, k) => `rounded-point-${k + 1}`)].forEach((name) => {
      const { rows, coefficients, standardErrors } = startCase(name);
      const table = glmOver(rows, 2);
      [0, 1].forEach((k) => {
        assertNear(numberAt(table, k + 1, COEFFICIENT_COLUMN), coefficients[k] ?? Number.NaN, START_TOLERANCE, `${name} coef ${k}`);
        assertNear(numberAt(table, k + 1, SE_COLUMN), standardErrors[k] ?? Number.NaN, START_TOLERANCE, `${name} se ${k}`);
      });
    });
  });

  it("fits a design too tall for one program, its narrow row first or last", () => {
    const { rows, coefficients, standardErrors } = startCase("tall");
    [rows, [...rows].reverse()].forEach((ordered, at) => {
      const table = glmOver(ordered, 2);
      [0, 1].forEach((k) => {
        assertNear(numberAt(table, k + 1, COEFFICIENT_COLUMN), coefficients[k] ?? Number.NaN, START_TOLERANCE, `coef ${k}, order ${at}`);
        assertNear(numberAt(table, k + 1, SE_COLUMN), standardErrors[k] ?? Number.NaN, START_TOLERANCE, `se ${k}, order ${at}`);
      });
    });
  });
});
