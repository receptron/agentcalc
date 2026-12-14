// CRONBACH.ALPHA, ICC, FLEISS.KAPPA, KRIPPENDORFF.ALPHA and KENDALL.W, which Excel and Google Sheets do not
// have. Checked against pingouin, statsmodels, krippendorff and scipy (fixtures/reliability-reference.json,
// from tests/tools/generate_reliability_reference.py) to the issue's tolerance, then the argument rules both
// ways, the pure rules, and generated properties, which print their seed; rerun them with
// RELIABILITY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose } from "./closeness.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials } from "./seededRandom.ts";
import { aggregateRaters, fleissKappa, kendallW, KRIPPENDORFF_LEVELS, krippendorffAlpha } from "../../src/engine/functions/rater-agreement-math.ts";
import { countRows, labelRows, unitRatings } from "../../src/engine/functions/rating-table-math.ts";
import { cronbachAlpha, ICC_TYPES, iccCoefficients, meanSquares, type IccType, type MeanSquares } from "../../src/engine/functions/reliability-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// The issue pins every reference value to this.
const TOLERANCE = 1e-12;
const COLUMNS = "ABCDEFGHIJ";

type Expected = number | string | (string | number)[][];

interface ReferenceCase {
  function: string;
  table: (number | string | null)[][];
  options: string;
  expected: Expected;
}

const isCase = (value: unknown): value is ReferenceCase => isObject(value) && typeof Reflect.get(value, "function") === "string";
const cases = referenceCases("reliability-reference.json", isCase);

const stored = (table: readonly (readonly (number | string | null | boolean)[])[]): StoredCellValue[][] => table.map((row) => row.map((cell) => cell ?? ""));

/** What `=name(A1:…options)` spills beside `table`. */
function answerOf(name: string, table: readonly (readonly (number | string | null | boolean)[])[], options: string): CellValue[][] {
  const width = table.reduce((widest, row) => Math.max(widest, row.length), 0);
  return spilledBeside(`=${name}(A1:${COLUMNS[width - 1] ?? "A"}${table.length}${options})`, stored(table));
}

const scalarOf = (name: string, table: readonly (readonly (number | string | null | boolean)[])[], options = ""): CellValue =>
  answerOf(name, table, options)[0]?.[0] ?? "";
const expectNumber = (actual: CellValue | undefined, expected: number, label: string): void => assertRelativelyClose(actual, expected, label, TOLERANCE);

function expectCell(actual: CellValue | undefined, expected: string | number, label: string): void {
  if (typeof expected === "number") expectNumber(actual, expected, label);
  else assert.equal(actual, expected, label);
}

describe("against pingouin, statsmodels, krippendorff and scipy", () => {
  it("answers every case of the fixture", () => {
    cases.forEach(({ function: name, table, options, expected }, index) => {
      const answer = answerOf(name, table, options);
      const label = `case ${index} ${name}${options}`;
      if (Array.isArray(expected)) expected.forEach((row, r) => row.forEach((cell, c) => expectCell(answer[r]?.[c], cell, `${label} [${r}][${c}]`)));
      else expectCell(answer[0]?.[0], expected, label);
    });
  });

  it("covers every function, level, method and missing ratings", () => {
    ["CRONBACH.ALPHA", "ICC", "FLEISS.KAPPA", "KRIPPENDORFF.ALPHA", "KENDALL.W"].forEach((name) =>
      assert.ok(
        cases.some((c) => c.function === name),
        name,
      ),
    );
    ['"ordinal"', '"interval"', '"ratio"', '"randolph"', ",TRUE"].forEach((text) =>
      assert.ok(
        cases.some((c) => c.options.includes(text)),
        text,
      ),
    );
    ["CRONBACH.ALPHA", "ICC", "KRIPPENDORFF.ALPHA"].forEach((name) =>
      assert.ok(
        cases.some((c) => c.function === name && c.table.flat().includes(null)),
        name,
      ),
    );
    assert.ok(cases.some((c) => c.table.flat().some((cell) => typeof cell === "string")));
  });
});

const ITEMS = [
  [3, 4, 3, 5],
  [2, 2, 3, 2],
  [5, 4, 5, 5],
  [1, 2, 1, 2],
  [4, 4, 3, 4],
];

describe("arguments and refusals", () => {
  it("CRONBACH.ALPHA: the default confidence, detail TRUE as a label column, confidence outside (0, 1) #NUM!", () => {
    assert.equal(scalarOf("CRONBACH.ALPHA", ITEMS), answerOf("CRONBACH.ALPHA", ITEMS, ",0.95,TRUE")[0]?.[1]);
    assert.deepEqual(
      answerOf("CRONBACH.ALPHA", ITEMS, ",,TRUE").map((row) => row[0]),
      ["alpha", "ci_lower", "ci_upper", "n", "k"],
    );
    [",0", ",1", ",-0.5"].forEach((options) => assert.equal(scalarOf("CRONBACH.ALPHA", ITEMS, options), NUM_ERROR.code, options));
  });

  it("CRONBACH.ALPHA and ICC: fewer than two rows or columns #N/A, a constant total #DIV/0!", () => {
    assert.equal(scalarOf("CRONBACH.ALPHA", [[1], [2], [3]]), NA_ERROR.code);
    assert.equal(scalarOf("CRONBACH.ALPHA", [[1, 2]]), NA_ERROR.code);
    assert.equal(scalarOf("ICC", [[1, 2]], ',"ICC1"'), NA_ERROR.code);
    assert.equal(
      scalarOf("CRONBACH.ALPHA", [
        [1, 3],
        [2, 2],
        [3, 1],
      ]),
      DIV_ZERO_ERROR.code,
    );
    assert.equal(
      scalarOf(
        "ICC",
        [
          [2, 2],
          [2, 2],
          [2, 2],
        ],
        ',"ICC2"',
      ),
      DIV_ZERO_ERROR.code,
    );
  });

  it("drops a row with a blank or text for the listwise functions", () => {
    const gappy = [...ITEMS, [7, "", 1, 1], [7, "x", 1, 1]];
    ["CRONBACH.ALPHA", "ICC", "KENDALL.W"].forEach((name) => assert.deepEqual(answerOf(name, gappy, ""), answerOf(name, ITEMS, ""), name));
  });

  it("ICC: reads the short names and pingouin's in any case, and is #VALUE! for another", () => {
    const pairs: [string, string][] = [
      ["ICC1", "ICC(1,1)"],
      ["icc2", "icc(a,1)"],
      ["ICC3", "ICC(C,1)"],
      ["ICC1K", "ICC(1,k)"],
      ["ICC2k", "ICC(A,K)"],
      ["ICC3k", "ICC(C,k)"],
    ];
    const table = answerOf("ICC", ITEMS, "");
    pairs.forEach(([short, long], row) => {
      assert.equal(scalarOf("ICC", ITEMS, `,"${short}"`), scalarOf("ICC", ITEMS, `,"${long}"`));
      assert.equal(scalarOf("ICC", ITEMS, `,"${short}"`), table[row + 1]?.[1]);
    });
    assert.equal(scalarOf("ICC", ITEMS, ',"ICC4"'), VALUE_ERROR.code);
  });

  it("FLEISS.KAPPA: text alike in any case, unequal counts #N/A, counts that are not whole #NUM!, another method #VALUE!", () => {
    const upper = [
      ["A", "A", "B"],
      ["b", "B", "b"],
      ["a", "c", "C"],
    ];
    const lower = upper.map((row) => row.map((label) => label.toLowerCase()));
    assert.equal(scalarOf("FLEISS.KAPPA", upper), scalarOf("FLEISS.KAPPA", lower));
    assert.equal(
      scalarOf(
        "FLEISS.KAPPA",
        [
          [2, 1],
          [1, 1],
        ],
        ",,TRUE",
      ),
      NA_ERROR.code,
    );
    assert.equal(scalarOf("FLEISS.KAPPA", [[1.5, 1.5]], ",,TRUE"), NUM_ERROR.code);
    assert.equal(
      scalarOf(
        "FLEISS.KAPPA",
        [
          [1, "x"],
          [1, 1],
        ],
        ",,TRUE",
      ),
      VALUE_ERROR.code,
    );
    assert.equal(
      scalarOf(
        "FLEISS.KAPPA",
        [
          [1, true],
          [1, 1],
        ],
        ",,TRUE",
      ),
      VALUE_ERROR.code,
    );
    assert.equal(scalarOf("FLEISS.KAPPA", [["a"], ["b"]]), NA_ERROR.code);
    assert.equal(scalarOf("FLEISS.KAPPA", upper, ',"cohen"'), VALUE_ERROR.code);
    assert.equal(
      scalarOf("FLEISS.KAPPA", [
        ["a", "a"],
        ["a", "a"],
      ]),
      DIV_ZERO_ERROR.code,
    );
  });

  it("KRIPPENDORFF.ALPHA: one rater or no unit with two ratings #N/A, one value #DIV/0!, text off nominal #VALUE!", () => {
    assert.equal(scalarOf("KRIPPENDORFF.ALPHA", [[1], [2]]), NA_ERROR.code);
    assert.equal(
      scalarOf("KRIPPENDORFF.ALPHA", [
        [1, null],
        [null, 2],
      ]),
      NA_ERROR.code,
    );
    assert.equal(
      scalarOf("KRIPPENDORFF.ALPHA", [
        [3, 3],
        [3, null],
      ]),
      DIV_ZERO_ERROR.code,
    );
    assert.equal(
      scalarOf(
        "KRIPPENDORFF.ALPHA",
        [
          ["a", "b"],
          ["a", "a"],
        ],
        ',"ordinal"',
      ),
      VALUE_ERROR.code,
    );
    assert.equal(
      typeof scalarOf("KRIPPENDORFF.ALPHA", [
        ["a", "b"],
        ["A", "a"],
      ]),
      "number",
    );
  });

  it("KENDALL.W: fewer than three objects or two raters #N/A, every rater tying everything #DIV/0!", () => {
    assert.equal(
      scalarOf("KENDALL.W", [
        [1, 2],
        [2, 1],
      ]),
      NA_ERROR.code,
    );
    assert.equal(scalarOf("KENDALL.W", [[1], [2], [3]]), NA_ERROR.code);
    assert.equal(
      scalarOf("KENDALL.W", [
        [1, 1],
        [1, 1],
        [1, 1],
      ]),
      DIV_ZERO_ERROR.code,
    );
    assert.equal(
      scalarOf("KENDALL.W", [
        [1, 1],
        [2, 2],
        [3, 3],
      ]),
      1,
    );
  });

  it("passes an error cell through", () => {
    ["CRONBACH.ALPHA", "ICC", "FLEISS.KAPPA", "KRIPPENDORFF.ALPHA", "KENDALL.W"].forEach((name) =>
      assert.equal(scalarOf(name, [...ITEMS, [1, "=NA()", 2, 3]]), NA_ERROR.code, name),
    );
  });
});

describe("the pure rules", () => {
  it("reads tables: blanks as missing, label rows listwise, counts whole and not negative", () => {
    assert.deepEqual(
      unitRatings([
        [1, ""],
        ["a", true],
      ]),
      [
        [1, null],
        ["a", 1],
      ],
    );
    assert.deepEqual(
      labelRows([
        [1, ""],
        ["a", true],
      ]),
      [["a", 1]],
    );
    assert.equal(countRows([[1, -1]]), NUM_ERROR);
    assert.equal(countRows([[1, "two"]]), VALUE_ERROR);
    assert.deepEqual(
      countRows([
        [1, 2],
        ["", 3],
      ]),
      [[1, 2]],
    );
  });

  it("counts labels as aggregate_raters does", () => {
    assert.deepEqual(
      aggregateRaters([
        ["x", "y", "X"],
        ["y", "y", "y"],
      ]),
      [
        [2, 1],
        [0, 3],
      ],
    );
  });

  it("answers Fleiss' kappa 1 for perfect agreement over two categories, and Krippendorff's 1 for agreeing units", () => {
    assert.equal(
      fleissKappa(
        [
          [3, 0],
          [0, 3],
        ],
        "fleiss",
      ),
      1,
    );
    assert.equal(
      krippendorffAlpha(
        [
          [1, 1],
          [2, 2],
          [3, null],
        ],
        "interval",
      ),
      1,
    );
  });

  it("answers Kendall's W 1 when every rater ranks alike", () => {
    const fit = kendallW([
      [1, 10],
      [2, 20],
      [3, 30],
      [4, 40],
    ]);
    assert.ok(!isSpreadsheetErrorValue(fit) && fit.w === 1);
  });
});

const SEED = Number(process.env["RELIABILITY_SEED"] ?? Date.now() % 1_000_000);
console.log(`RELIABILITY_SEED=${SEED}`);
const TRIALS = 30;
// Shifting every rating by a constant changes only the rounding of the sums.
const SHIFT_TOLERANCE = 1e-9;
const RATER_SHIFT = 3;
// The mean squares of a shifted table agree with the table's to about this, relative to each.
const MEAN_SQUARE_ROUNDING = 1e-13;
const MEAN_SQUARE_NAMES: readonly ("msb" | "msj" | "mse" | "msw")[] = ["msb", "msj", "mse", "msw"];

/** How far each ICC can move when every mean square moves by MEAN_SQUARE_ROUNDING of itself: where a coefficient's
 *  denominator nearly cancels (ICC(A,k) of −2246), that is far past SHIFT_TOLERANCE though nothing is wrong. */
function iccRoundingReach(squares: MeanSquares): (type: IccType) => number {
  const base = iccCoefficients(squares);
  const nudged = MEAN_SQUARE_NAMES.map((name) => iccCoefficients({ ...squares, [name]: squares[name] * (1 + MEAN_SQUARE_ROUNDING) }));
  return (type) => nudged.reduce((reach, each) => reach + Math.abs(each[type] - base[type]), 0);
}

/** Whether a shifted table's ICC agrees with the table's: within SHIFT_TOLERANCE, or the reach of rounding. An ICC
 *  whose denominator is 0, or comes to 0 within rounding (an unbounded reach), has no value for a shift to keep. */
const shiftAgrees = (before: number, after: number, reach: number): boolean =>
  !Number.isFinite(before) || !Number.isFinite(reach) || Math.abs(before - after) < Math.max(SHIFT_TOLERANCE, reach);

describe(`generated properties (RELIABILITY_SEED=${SEED})`, () => {
  it("Cronbach's alpha and every ICC do not change when the whole table is shifted, and ICC3 and ICC3k (consistency) do not change when each rater is shifted apart", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [n, k] = [3 + Math.floor(random() * 10), 2 + Math.floor(random() * 4)];
      const rows = Array.from({ length: n }, () => Array.from({ length: k }, () => Math.round(random() * 50) / 10));
      const shifted = rows.map((row) => row.map((value) => value + 7));
      const alpha = cronbachAlpha(rows, 0.95);
      const alphaShifted = cronbachAlpha(shifted, 0.95);
      if (isSpreadsheetErrorValue(alpha) || isSpreadsheetErrorValue(alphaShifted)) return;
      assert.ok(Math.abs(alpha.alpha - alphaShifted.alpha) < SHIFT_TOLERANCE);
      const squares = meanSquares(rows);
      const [icc, reach] = [iccCoefficients(squares), iccRoundingReach(squares)];
      const iccShifted = iccCoefficients(meanSquares(shifted));
      ICC_TYPES.forEach((type) => assert.ok(shiftAgrees(icc[type], iccShifted[type], reach(type)), `${type}: ${icc[type]} vs ${iccShifted[type]}`));
      const raterShifted = iccCoefficients(meanSquares(rows.map((row) => row.map((value, rater) => value + rater * RATER_SHIFT))));
      ICC_TYPES.filter((type) => type.startsWith("icc3")).forEach((type) =>
        assert.ok(shiftAgrees(icc[type], raterShifted[type], reach(type)), `${type}: ${icc[type]} vs ${raterShifted[type]}`),
      );
    });
  });

  it("Kendall's W lies in [0, 1] and does not change when a rater's scores are rescaled", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const [n, m] = [3 + Math.floor(random() * 8), 2 + Math.floor(random() * 5)];
      const rows = Array.from({ length: n }, () => Array.from({ length: m }, () => Math.floor(random() * 6)));
      const fit = kendallW(rows);
      const scaled = kendallW(rows.map((row) => row.map((value, rater) => value * (rater + 2) + rater)));
      if (isSpreadsheetErrorValue(fit) || isSpreadsheetErrorValue(scaled)) return;
      assert.ok(fit.w >= -1e-12 && fit.w <= 1 + 1e-12);
      assert.ok(Math.abs(fit.w - scaled.w) < 1e-12);
    });
  });

  it("Krippendorff's alpha does not depend on the order of the raters or units", () => {
    forTrials(SEED + 2, TRIALS, (random) => {
      const units = Array.from({ length: 3 + Math.floor(random() * 8) }, () =>
        Array.from({ length: 3 }, () => (random() < 0.2 ? null : 1 + Math.floor(random() * 4))),
      );
      const reordered = units.toReversed().map((unit) => unit.toReversed());
      KRIPPENDORFF_LEVELS.forEach((level) => {
        const a = krippendorffAlpha(units, level);
        const b = krippendorffAlpha(reordered, level);
        if (typeof a === "number" && typeof b === "number") assert.ok(Math.abs(a - b) < 1e-12, level);
        else assert.equal(a, b, level);
      });
    });
  });
});
