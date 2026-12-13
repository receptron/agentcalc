// ANOVA.RM and MANOVA, which Excel and Google Sheets do not have, against statsmodels' AnovaRM and
// MANOVA.mv_test (fixtures/repeated-measures-reference.json, from
// tests/tools/generate_repeated_measures_reference.py). Both are closed forms, so they agree to rounding.
// Then the argument rules both ways, the pure rules, and generated properties, which print their seed;
// rerun them with REPEATED_MEASURES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject, isRows } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { repeatedMeasuresTable } from "../../src/engine/functions/anova-rm-math.ts";
import { oneWayTable, twoFactorTable } from "../../src/engine/functions/anova-math.ts";
import { labelCodes, longData } from "../../src/engine/functions/long-data-math.ts";
import { manovaTable } from "../../src/engine/functions/manova-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// The same closed form in another order of floating-point operations.
const SAME_FORM = 1e-9;
const RM_HEADER = ["", "F Value", "Num DF", "Den DF", "Pr > F"];
const MANOVA_HEADER = ["", "Value", "Num DF", "Den DF", "F Value", "Pr > F"];
const STATISTICS = ["Wilks' lambda", "Pillai's trace", "Hotelling-Lawley trace", "Roy's greatest root"];

type Label = number | string;

interface AnovaRmCase {
  kind: "anova_rm";
  rows: (number | string)[][];
  effects: string[];
  table: (number | null)[][];
}

interface ManovaCase {
  kind: "manova";
  rows: (number | string)[][];
  /** null where statsmodels answers NaN (no denominator degrees of freedom): the engine's #NUM!. */
  table: (number | null)[][];
}

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isTable = (value: unknown): value is (number | null)[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => cell === null || typeof cell === "number"));
const isAnovaRmCase = (value: unknown): value is AnovaRmCase =>
  isObject(value) && field(value, "kind") === "anova_rm" && isRows(field(value, "rows")) && isTable(field(value, "table"));
const isManovaCase = (value: unknown): value is ManovaCase =>
  isObject(value) && field(value, "kind") === "manova" && isRows(field(value, "rows")) && isTable(field(value, "table"));
const isCase = (value: unknown): value is AnovaRmCase | ManovaCase => isAnovaRmCase(value) || isManovaCase(value);

const FIXTURE = "repeated-measures-reference.json";
const rmCases = referenceCases(FIXTURE, isCase).filter(isAnovaRmCase);
const manovaCases = referenceCases(FIXTURE, isCase).filter(isManovaCase);

const LETTER_A = 65;
const columnLetter = (index: number): string => String.fromCodePoint(LETTER_A + index);
const columnRange = (index: number, from: number, to: number): string => `${columnLetter(index)}${from}:${columnLetter(index)}${to}`;

const near = (actual: CellValue | undefined, expected: number, label: string): void => {
  assert.equal(typeof actual, "number", `${label} is ${String(actual)}`);
  const value = typeof actual === "number" ? actual : Number.NaN;
  assert.ok(Math.abs(value - expected) <= SAME_FORM * Math.max(1, Math.abs(expected)), `${label}: ${value} vs ${expected}`);
};

/** Two spilled tables alike: text equal, numbers to rounding. */
const expectAlike = (actual: CellValue[][], expected: CellValue[][]): void => {
  assert.equal(actual.length, expected.length);
  expected.forEach((row, r) =>
    row.forEach((cell, c) => (typeof cell === "number" ? near(actual[r]?.[c], cell, `${r},${c}`) : assert.equal(actual[r]?.[c], cell, `${r},${c}`))),
  );
};

const expectTable = (table: CellValue[][], names: readonly string[], expected: (number | null)[][]): void => {
  assert.equal(table.length, expected.length + 1);
  expected.forEach((row, r) => {
    assert.equal(table[r + 1]?.[0], names[r]);
    row.forEach((value, c) =>
      value === null ? assert.equal(table[r + 1]?.[c + 1], NUM_ERROR.code) : near(table[r + 1]?.[c + 1], value, `${names[r]} column ${c + 1}`),
    );
  });
};

/** ANOVA.RM over columns A (value), B (subject), C and D (levels) of `height` rows from row `from`. */
const rmFormula = (factors: number, from: number, height: number, tail = ""): string => {
  const ranges = Array.from({ length: factors + 2 }, (_, index) => columnRange(index, from, from + height - 1));
  return `=ANOVA.RM(${ranges.join(", ")}${tail})`;
};

describe("ANOVA.RM against statsmodels' AnovaRM", () => {
  rmCases.forEach((reference, index) => {
    const factors = (reference.rows[0]?.length ?? 2) - 2;
    it(`case ${index}: ${factors} within factor(s), ${reference.rows.length} rows`, () => {
      const table = spilledBeside(rmFormula(factors, 1, reference.rows.length), reference.rows);
      assert.deepEqual(table[0], RM_HEADER);
      expectTable(table, factors === 1 ? ["within1"] : ["within1", "within2", "within1:within2"], reference.table);
    });
  });

  rmCases.slice(0, 4).forEach((reference, index) => {
    const factors = (reference.rows[0]?.length ?? 2) - 2;
    it(`has_header names the effects by the within headers (case ${index})`, () => {
      const rows = [["y", "subj", "fa", "fb"].slice(0, factors + 2), ...reference.rows];
      const tail = factors === 1 ? ", , TRUE" : ", TRUE";
      const table = spilledBeside(rmFormula(factors, 1, rows.length, tail), rows);
      expectTable(table, reference.effects, reference.table);
    });
  });
});

describe("MANOVA against statsmodels' MANOVA.mv_test", () => {
  manovaCases.forEach((reference, index) => {
    const responses = (reference.rows[0]?.length ?? 1) - 1;
    it(`case ${index}: ${responses} responses, ${reference.rows.length} rows`, () => {
      const height = reference.rows.length;
      const table = spilledBeside(`=MANOVA(B1:${columnLetter(responses)}${height}, A1:A${height})`, reference.rows);
      assert.deepEqual(table[0], MANOVA_HEADER);
      expectTable(table, STATISTICS, reference.table);
    });
  });

  it("has_header skips the first row", () => {
    const reference = manovaCases[0];
    assert.ok(reference);
    const responses = (reference.rows[0]?.length ?? 1) - 1;
    const rows = [["g", ...Array.from({ length: responses }, (_, j) => `y${j + 1}`)], ...reference.rows];
    const table = spilledBeside(`=MANOVA(B1:${columnLetter(responses)}${rows.length}, A1:A${rows.length}, TRUE)`, rows);
    expectTable(table, STATISTICS, reference.table);
  });

  it("answers an error in a header row rather than skipping it", () => {
    const reference = manovaCases[0];
    assert.ok(reference);
    const responses = (reference.rows[0]?.length ?? 1) - 1;
    const formula = `=MANOVA(B1:${columnLetter(responses)}${reference.rows.length + 1}, A1:A${reference.rows.length + 1}, TRUE)`;
    const names = Array.from({ length: responses }, (_, j) => `y${j + 1}`);
    assert.deepEqual(spilledBeside(formula, [["g", "=NA()", ...names.slice(1)], ...reference.rows]), [[NA_ERROR.code]]);
    assert.deepEqual(spilledBeside(formula, [["=1/0", ...names], ...reference.rows]), [[DIV_ZERO_ERROR.code]]);
  });
});

describe("ANOVA.RM's header row", () => {
  it("answers a data error before an error in has_header or a range of the wrong shape", () => {
    const rows = [
      ["=1/0", "s1", 1],
      [2, "s1", 2],
      [3, "s2", 1],
      [4, "s2", 2],
    ];
    assert.deepEqual(spilledBeside("=ANOVA.RM(A1:A4, B1:B4, C1:C4, , NA())", rows), [[DIV_ZERO_ERROR.code]]);
    assert.deepEqual(spilledBeside("=ANOVA.RM(A1:A4, B1:B4, B1:C4)", rows), [[DIV_ZERO_ERROR.code]]);
    assert.deepEqual(spilledBeside("=MANOVA(A1:A4, B1:B4, NA())", rows), [[DIV_ZERO_ERROR.code]]);
    assert.deepEqual(spilledBeside("=MANOVA(A1:A4, B1:C4)", rows), [[DIV_ZERO_ERROR.code]]);
  });

  it("answers an error in a header row rather than skipping it", () => {
    const reference = rmCases[0];
    assert.ok(reference);
    const factors = (reference.rows[0]?.length ?? 2) - 2;
    const header = ["y", "subj", "fa", "fb"].slice(0, factors + 2);
    const tail = factors === 1 ? ", , TRUE" : ", TRUE";
    const formula = rmFormula(factors, 1, reference.rows.length + 1, tail);
    [0, 1, 2].forEach((column) => {
      const rows = [header.map((cell, index) => (index === column ? "=NA()" : cell)), ...reference.rows];
      assert.deepEqual(spilledBeside(formula, rows), [[NA_ERROR.code]], `column ${column}`);
    });
  });
});

/** A balanced one-factor design: subject s, level l, value values[s][l]. */
const oneFactorRows = (values: readonly (readonly number[])[]): StoredCellValue[][] =>
  values.flatMap((row, subject) => row.map((value, level) => [value, `s${subject + 1}`, level + 1]));

const SMALL = [
  [3, 5, 4],
  [2, 6, 7],
  [4, 4, 6],
  [1, 3, 5],
];

const rows = oneFactorRows(SMALL);
const formula = rmFormula(1, 1, rows.length);
const base = spilledBeside(formula, rows);

describe("ANOVA.RM's argument rules", () => {
  it("answers the same whatever the order of the rows", () => {
    expectAlike(spilledBeside(formula, rows.toReversed()), base);
  });

  it("leaves a row out that is blank throughout, and reads rows as well as columns", () => {
    assert.deepEqual(spilledBeside(rmFormula(1, 1, rows.length + 1), [...rows, ["", "", ""]]), base);
    const across = rows[0]?.map((_, col) => rows.map((row) => row[col] ?? "")) ?? [];
    const height = rows.length;
    const table = spilledBeside(`=ANOVA.RM(A1:${columnLetter(height - 1)}1, A2:${columnLetter(height - 1)}2, A3:${columnLetter(height - 1)}3)`, across);
    assert.deepEqual(
      table.map((row) => row.slice(0, 5)),
      base,
    );
  });

  it("is #N/A for a subject missing a cell, a cell observed twice, or lengths that differ", () => {
    assert.deepEqual(spilledBeside(rmFormula(1, 1, rows.length - 1), rows), [[NA_ERROR.code]]);
    assert.deepEqual(spilledBeside(rmFormula(1, 1, rows.length + 1), [...rows, [9, "s1", 1]]), [[NA_ERROR.code]]);
    assert.deepEqual(spilledBeside(`=ANOVA.RM(A1:A12, B1:B11, C1:C12)`, rows), [[NA_ERROR.code]]);
    const blankValue = rows.map((row, index) => (index === 0 ? ["", ...row.slice(1)] : row));
    assert.deepEqual(spilledBeside(formula, blankValue), [[NA_ERROR.code]]);
  });

  it("is #DIV/0! for a single subject or a single level, and an error mean square of 0", () => {
    assert.deepEqual(spilledBeside(rmFormula(1, 1, 3), rows), [[DIV_ZERO_ERROR.code]]);
    const oneLevel = SMALL.map((row, subject) => [row[0] ?? 0, `s${subject + 1}`, 1]);
    assert.deepEqual(spilledBeside(rmFormula(1, 1, 4), oneLevel), [[DIV_ZERO_ERROR.code]]);
    const additive = oneFactorRows([
      [1, 2, 4],
      [2, 3, 5],
    ]);
    assert.deepEqual(spilledBeside(rmFormula(1, 1, 6), additive)[1], ["within1", DIV_ZERO_ERROR.code, 2, 2, DIV_ZERO_ERROR.code]);
  });
});

describe("ANOVA.RM's argument rules", () => {
  it("is #VALUE! for a value that is text or a logical, or an argument that is a block; errors pass through", () => {
    assert.deepEqual(
      spilledBeside(
        formula,
        rows.map((row, index) => (index === 2 ? ["x", ...row.slice(1)] : row)),
      ),
      [[VALUE_ERROR.code]],
    );
    assert.deepEqual(
      spilledBeside(
        formula,
        rows.map((row, index) => (index === 2 ? [true, ...row.slice(1)] : row)),
      ),
      [[VALUE_ERROR.code]],
    );
    assert.deepEqual(spilledBeside(`=ANOVA.RM(A1:B12, B1:B12, C1:C12)`, rows), [[VALUE_ERROR.code]]);
    assert.deepEqual(
      spilledBeside(
        formula,
        rows.map((row, index) => (index === 5 ? [row[0] ?? 0, "s2", "=1/0"] : row)),
      ),
      [[DIV_ZERO_ERROR.code]],
    );
    assert.deepEqual(spilledBeside(`=ANOVA.RM(A1:A12, B1:B12, C1:C12, , "x")`, rows), [[VALUE_ERROR.code]]);
  });

  it("matches labels as UNIQUE does, text without regard to case and TRUE as 1", () => {
    const cased = rows.map((row) => [row[0] ?? 0, String(row[1]).toUpperCase(), row[2] === 1 ? true : (row[2] ?? 0)]);
    const mixed = cased.map((row, index) => (index % 2 === 0 ? [row[0] ?? 0, String(row[1]).toLowerCase(), row[2] ?? 0] : row));
    expectAlike(spilledBeside(formula, mixed), base);
  });
});

describe("MANOVA's argument rules", () => {
  const rows: StoredCellValue[][] = [
    ["a", 1, 4],
    ["a", 2, 5],
    ["a", 3, 7],
    ["b", 4, 4],
    ["b", 6, 2],
    ["b", 5, 3],
    ["c", 2, 2],
    ["c", 3, 4],
    ["c", 1, 1],
  ];
  const formula = "=MANOVA(B1:C9, A1:A9)";

  it("is #DIV/0! for a single group, #N/A for lengths that differ", () => {
    assert.deepEqual(
      spilledBeside(
        formula,
        rows.map((row) => ["a", ...row.slice(1)]),
      ),
      [[DIV_ZERO_ERROR.code]],
    );
    assert.deepEqual(spilledBeside("=MANOVA(B1:C9, A1:A8)", rows), [[NA_ERROR.code]]);
  });

  it("is #NUM! for collinear responses or fewer error degrees of freedom than responses", () => {
    const collinear = rows.map((row) => [...row, Number(row[1]) + 2 * Number(row[2])]);
    assert.deepEqual(spilledBeside("=MANOVA(B1:D9, A1:A9)", collinear), [[NUM_ERROR.code]]);
    assert.deepEqual(
      spilledBeside(
        "=MANOVA(B1:C3, A1:A3)",
        [rows[0], rows[1], rows[3]].filter((row) => row !== undefined),
      ),
      [[NUM_ERROR.code]],
    );
  });

  it("is #VALUE! for a response that is text, leaves blank rows out, passes errors through", () => {
    assert.deepEqual(
      spilledBeside(
        formula,
        rows.map((row, index) => (index === 1 ? ["a", "x", 5] : row)),
      ),
      [[VALUE_ERROR.code]],
    );
    expectAlike(spilledBeside("=MANOVA(B1:C10, A1:A10)", [...rows, ["", "", ""]]), spilledBeside(formula, rows));
    assert.deepEqual(
      spilledBeside(
        formula,
        rows.map((row, index) => (index === 1 ? ["a", "=NA()", 5] : row)),
      ),
      [[NA_ERROR.code]],
    );
    assert.deepEqual(spilledBeside("=MANOVA(B1:C9, A1:B9)", rows), [[VALUE_ERROR.code]]);
  });
});

describe("the pure readers", () => {
  it("longData keeps complete rows and reports the first error", () => {
    assert.deepEqual(longData([[1], [""], [3]], [["a", "b", "c"]]), { numbers: [[1], [3]], labels: [["a", "c"]] });
    assert.deepEqual(longData([[1], [2]], [["a", ""]]), { numbers: [[1]], labels: [["a"]] });
    assert.equal(longData([[1], [REF_ERROR]], [["a", NA_ERROR]]), REF_ERROR);
    assert.equal(longData([[1], [2]], [["a"]]), NA_ERROR);
    assert.deepEqual(longData([], [[]]), { numbers: [], labels: [[]] });
  });

  it("labelCodes numbers the distinct labels in their first order", () => {
    assert.deepEqual(labelCodes(["b", "A", "B", 1, "a", 1]), { codes: [0, 1, 0, 2, 1, 2], count: 3 });
    assert.deepEqual(labelCodes([]), { codes: [], count: 0 });
  });

  it("repeatedMeasuresTable answers #DIV/0! with no data, and names the interaction from its factors", () => {
    assert.equal(repeatedMeasuresTable({ values: [], subjects: [], within: [[]] }, ["a"]), DIV_ZERO_ERROR);
    const subjects = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3];
    const table = repeatedMeasuresTable(
      { values: [1, 4, 2, 8, 3, 3, 5, 1, 2, 6, 4, 4], subjects, within: [subjects.map((_, i) => i % 2), subjects.map((_, i) => Math.floor(i / 2) % 2)] },
      ["time", "dose"],
    );
    assert.ok(Array.isArray(table));
    assert.deepEqual(
      table.map((row) => row[0]),
      ["", "time", "dose", "time:dose"],
    );
  });

  it("manovaTable answers no difference when the group means agree", () => {
    const table = manovaTable(
      [
        [1, 2],
        [3, 5],
        [2, 1],
        [3, 5],
        [1, 2],
        [2, 1],
      ],
      [0, 0, 0, 1, 1, 1],
      2,
    );
    assert.ok(Array.isArray(table));
    assert.deepEqual(
      table.slice(1).map((row) => [row[1], row[4], row[5]]),
      [
        [1, 0, 1],
        [0, 0, 1],
        [0, 0, 1],
        [0, 0, 1],
      ],
    );
  });
});

const SEED = Number(process.env["REPEATED_MEASURES_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const gauss = (random: Random): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const cellAt = (table: unknown, row: number, col: number): unknown => (Array.isArray(table) && Array.isArray(table[row]) ? table[row][col] : undefined);
const numberAt = (table: unknown, row: number, col: number): number => {
  const cell = cellAt(table, row, col);
  return typeof cell === "number" ? cell : Number.NaN;
};
const closeTo = (actual: number, expected: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= SAME_FORM * Math.max(1, Math.abs(expected)), `${label}: ${actual} vs ${expected} (seed ${SEED})`);

/** A random balanced one-factor design as a subjects × levels grid. */
const randomGrid = (random: Random): number[][] => {
  const [subjects, levels] = [2 + Math.floor(random() * 6), 2 + Math.floor(random() * 4)];
  return Array.from({ length: subjects }, () => Array.from({ length: levels }, () => Math.round(gauss(random) * 100) / 10));
};

const designOf = (grid: readonly number[][]): { values: number[]; subjects: Label[]; within: Label[][] } => ({
  values: grid.flat(),
  subjects: grid.flatMap((row, s) => row.map(() => s)),
  within: [grid.flatMap((row) => row.map((_, l) => `L${l}`))],
});

const TENTHS = 10;
const tenths = (value: number): number => Math.round(value * TENTHS);
/** Whether every subject differs from the first by the same amount at each level, counted exactly in
 *  tenths: the subject × level residual is then 0, and only rounding in doubles. */
const isAdditive = (grid: readonly number[][]): boolean =>
  grid.every((row) => row.every((value, l) => tenths(value) - tenths(row[0] ?? 0) - tenths(grid[0]?.[l] ?? 0) + tenths(grid[0]?.[0] ?? 0) === 0));
// An effect over rounding noise lands near 1e29 or beyond at these sizes; no real effect over a residual of tenths comes near.
const UNBOUNDED_F = 1e12;
/** An F with no residual to divide by: #DIV/0! where the residual is exactly 0, else rounding's huge ratio. */
const assertUnbounded = (f: unknown, label: string): void =>
  assert.ok(f === DIV_ZERO_ERROR || (typeof f === "number" && f >= UNBOUNDED_F), `${label}: ${String(f)} (seed ${SEED})`);

/** ANOVA.RM's F and p against ANOVA2's Columns, and ANOVA.RM's F for `moved` against the grid's own. On an
 *  additive grid F is rounding noise over rounding noise in every implementation (statsmodels' AnovaRM
 *  too), so each is only asked to be unbounded. */
function checkAgainstTwoWay(grid: number[][], moved: number[][]): void {
  const rm = repeatedMeasuresTable(designOf(grid), ["f"]);
  const twoWay = twoFactorTable(grid, 1);
  const shifted = repeatedMeasuresTable(designOf(moved), ["f"]);
  if (isAdditive(grid)) {
    [cellAt(rm, 1, 1), cellAt(twoWay, 2, 4), cellAt(shifted, 1, 1)].forEach((value) => assertUnbounded(value, "F of an additive grid"));
    return;
  }
  closeTo(numberAt(rm, 1, 1), numberAt(twoWay, 2, 4), "F against ANOVA2's Columns");
  closeTo(numberAt(rm, 1, 4), numberAt(twoWay, 2, 5), "p against ANOVA2's Columns");
  closeTo(numberAt(shifted, 1, 1), numberAt(rm, 1, 1), "subject shift");
}

describe("an additive one-factor grid", () => {
  it("answers an unbounded F from ANOVA.RM and ANOVA2 alike, as statsmodels' AnovaRM does", () => {
    // Each row falls 2.9 from L0 to L1: statsmodels 0.15.0 answers F ≈ 1.1e30 here, and inf for [[1, 2], [3, 4]].
    [
      [
        [1.1, -1.8],
        [14.8, 11.9],
      ],
      [
        [1, 2],
        [3, 4],
      ],
    ].forEach((grid) => {
      assert.ok(isAdditive(grid));
      assertUnbounded(cellAt(repeatedMeasuresTable(designOf(grid), ["f"]), 1, 1), "ANOVA.RM");
      assertUnbounded(cellAt(twoFactorTable(grid, 1), 2, 4), "ANOVA2");
    });
  });

  it("is told apart from a grid one tenth away", () => {
    assert.ok(
      !isAdditive([
        [1.1, -1.8],
        [14.8, 11.8],
      ]),
    );
  });
});

describe(`generated properties (REPEATED_MEASURES_SEED=${SEED})`, () => {
  it("ANOVA.RM with one factor is ANOVA2 without replication, and shifting a subject changes nothing", () => {
    forTrials(SEED, TRIALS, (random) => {
      const grid = randomGrid(random);
      const moved = grid.map((row) => {
        const shift = pick(random, [-3, 0, 7]);
        return row.map((value) => value + shift);
      });
      checkAgainstTwoWay(grid, moved);
    });
  });

  // With (v − p − 1)/2 at or below 0 statsmodels takes another Hotelling-Lawley approximation, so every group has three or more.
  // statsmodels drops a root θ = λ/(1+λ) at or below this, so means that nearly coincide give F = 0.
  const DROPPED_ROOT = 1e-8;
  // ANOVA.TABLE's last column, after Source of Variation, SS, df, MS, F, P-value and F crit.
  const ETA_SQUARED_COLUMN = 7;
  it("MANOVA with one response gives the one-way ANOVA F for all four statistics (0 where the root is dropped)", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const groups = 2 + Math.floor(random() * 3);
      const members = Array.from({ length: groups }, () => Array.from({ length: 3 + Math.floor(random() * 4) }, () => gauss(random) + random()));
      const table = manovaTable(
        members.flat().map((value) => [value]),
        members.flatMap((group, g) => group.map(() => g)),
        groups,
      );
      const oneWay = oneWayTable(members);
      const etaSquared = numberAt(oneWay, 1, ETA_SQUARED_COLUMN);
      const f = etaSquared <= DROPPED_ROOT ? 0 : numberAt(oneWay, 1, 4);
      [1, 2, 3, 4].forEach((row) => closeTo(numberAt(table, row, 4), f, `statistic ${row}`));
    });
  });

  it("MANOVA does not change under an invertible linear map of the responses", () => {
    forTrials(SEED + 2, TRIALS, (random) => {
      const groups = 2 + Math.floor(random() * 3);
      const rows = Array.from({ length: groups * 5 }, () => [gauss(random), gauss(random)]);
      const codes = rows.map((_, index) => index % groups);
      const [a, b, c, d] = [1 + random(), random() - 0.5, random() - 0.5, 1 + random()];
      const mapped = rows.map(([x = 0, y = 0]) => [a * x + b * y + 3, c * x + d * y - 1]);
      const [plain, transformed] = [manovaTable(rows, codes, groups), manovaTable(mapped, codes, groups)];
      [1, 2, 3, 4].forEach((row) => [1, 4, 5].forEach((col) => closeTo(numberAt(transformed, row, col), numberAt(plain, row, col), `${row},${col}`)));
    });
  });
});
