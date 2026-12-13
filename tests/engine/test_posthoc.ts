// GAMESHOWELL.TEST, DUNN.TEST, CONOVER.TEST and NEMENYI.TEST, which Excel and Google Sheets do not have.
// Checked against pingouin and scikit-posthocs (the fixture written by
// tests/tools/generate_posthoc_reference.py), against the argument and error rules, and over generated
// samples for what the tests must keep: rank tests unmoved by any increasing change of the values, the
// Games-Howell T, df and p unmoved by a change of scale, a swapped pair negating its difference only,
// and Bonferroni's p being the raw p times the pairs. Generated cases print their seed; rerun one with
// POSTHOC_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { expectTablesCover, isClose, referenceTables, rowsOf } from "./scipyReference.ts";
import { studentizedRangeUpper, studentizedRangeUpperAtRootTwo } from "../../src/engine/functions/studentized-range-math.ts";
import { conover, dunn } from "../../src/engine/functions/rank-posthoc-math.ts";
import { nemenyi } from "../../src/engine/functions/nemenyi-math.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const FIXTURE = "posthoc-reference.json";
const LETTERS = "ABCDEFGHIJKL";

const rangesOf = (groups: readonly unknown[][]): string => groups.map((group, index) => `${LETTERS[index]}1:${LETTERS[index]}${group.length}`).join(",");
const table = (formula: string, groups: readonly number[][]): CellValue[][] => spilledBeside(formula, rowsOf(groups));
const answer = (formula: string, groups: readonly (number | string)[][]): CellValue | undefined =>
  valuesOf(
    [formula],
    groups.map((group) => [...group]),
  )[0];

/** scipy's studentized_range.sf is good to about 1e-15 absolute, so deep in the tail it parts from the
 *  engine in the ninth digit; mpmath sides with the engine there (the pinned case below). */
const STUDENTIZED_TAIL_FLOOR = 1e-14;
const GAMES_HOWELL_P_COLUMN = 8;
const FIXTURE_TOLERANCE = 1e-9;
const NO_FLOOR = 1e-300;

const floorAt = (formula: string, column: number): number =>
  formula.startsWith("=GAMESHOWELL.TEST") && column === GAMES_HOWELL_P_COLUMN ? STUDENTIZED_TAIL_FLOOR : NO_FLOOR;

const fixtureCellMatches = (actual: CellValue | undefined, expected: string, floor: number): boolean =>
  expected === "" || Number.isNaN(Number(expected)) ? actual === expected : isClose(actual, Number(expected), FIXTURE_TOLERANCE, floor);

describe("against pingouin and scikit-posthocs", () => {
  it("spills every table of the fixture within 1e-9, Games-Howell's p to scipy's absolute accuracy", () => {
    referenceTables(FIXTURE).forEach(({ formula, columns, values }) => {
      const spilled = spilledBeside(formula, rowsOf(columns));
      values.forEach((row, r) =>
        row.forEach((value, c) =>
          assert.ok(fixtureCellMatches(spilled[r]?.[c], value, floorAt(formula, c)), `${formula} [${r},${c}]: ${String(spilled[r]?.[c])} vs ${value}`),
        ),
      );
    });
  });

  it("answers mpmath's studentized range tail where scipy's is off in the ninth digit", () => {
    // mpmath at 30 digits over the same double integral: 6.42184777727460e-7 (scipy: 6.421847736914899e-7).
    assert.ok(isClose(studentizedRangeUpper(12.477606225495355, 6, 18.46690483866639), 6.4218477772746e-7, 1e-12));
    // Games-Howell's path: the same tail at √2·T, T = q/√2.
    assert.ok(isClose(studentizedRangeUpperAtRootTwo(12.477606225495355 / Math.SQRT2, 6, 18.46690483866639), 6.4218477772746e-7, 1e-12));
  });

  it("covers each test, each adjustment, and the tables that are #DIV/0!", () => {
    expectTablesCover(
      FIXTURE,
      ["GAMESHOWELL.TEST", "DUNN.TEST", "CONOVER.TEST", "NEMENYI.TEST", '"holm"', '"bonferroni"', '"fdr_bh"', '"fdr_by"', '"sidak"', '"hommel"'],
      ["#DIV/0!", "pval", "mean_A", "q"],
    );
    const formulas = referenceTables(FIXTURE).map(({ formula }) => formula);
    ["DUNN.TEST(", "CONOVER.TEST("].forEach((name) =>
      STATSMODELS_METHODS.forEach((method) =>
        assert.ok(
          formulas.some((formula) => formula.startsWith(`=${name}`) && formula.includes(`"${method}"`)),
          `${name} ${method}`,
        ),
      ),
    );
  });
});

// The adjustments under statsmodels' own names; the others are aliases of these.
const STATSMODELS_METHODS = ["holm", "bonferroni", "fdr_bh", "fdr_by", "sidak", "hommel", "holm-sidak", "simes-hochberg", "fdr_tsbh"];

const ISSUE = [
  [6, 8, 7, 9, 7.5],
  [4, 5, 3, 6, 2],
  [9, 14, 10, 12, 15],
];
const GROUPS = "A1:A5,B1:B5,C1:C5";

describe("the layout", () => {
  it("spills a header, then one row per pair in TUKEY.HSD's order", () => {
    const expected = [
      ["GAMESHOWELL.TEST", ["A", "B", "mean_A", "mean_B", "diff", "se", "T", "df", "pval"]],
      ["DUNN.TEST", ["group1", "group2", "diff", "z", "pval"]],
      ["CONOVER.TEST", ["group1", "group2", "diff", "t", "pval"]],
      ["NEMENYI.TEST", ["group1", "group2", "diff", "q", "pval"]],
    ] as const;
    expected.forEach(([name, header]) => {
      const rows = table(`=${name}(${GROUPS})`, ISSUE);
      assert.deepEqual(rows[0], header, name);
      assert.deepEqual(
        rows.slice(1).map((row) => row.slice(0, 2)),
        [
          [1, 2],
          [1, 3],
          [2, 3],
        ],
        name,
      );
    });
  });

  it("gives Games-Howell's means and difference as pingouin does", () => {
    const [, first] = table(`=GAMESHOWELL.TEST(${GROUPS})`, ISSUE);
    assert.deepEqual(first?.slice(2, 5), [7.5, 4, 3.5]);
  });
});

describe("the argument and error rules", () => {
  it("reads the adjustment in any case, and refuses one PADJUST does not know", () => {
    assert.deepEqual(table(`=DUNN.TEST(${GROUPS},"HOLM")`, ISSUE), table(`=DUNN.TEST(${GROUPS},"holm")`, ISSUE));
    assert.deepEqual(table(`=DUNN.TEST(${GROUPS},"bh")`, ISSUE), table(`=DUNN.TEST(${GROUPS},"fdr_bh")`, ISSUE));
    assert.deepEqual(table(`=CONOVER.TEST(${GROUPS},"none")`, ISSUE), table(`=CONOVER.TEST(${GROUPS})`, ISSUE));
    ["DUNN.TEST", "CONOVER.TEST"].forEach((name) => assert.equal(answer(`=${name}(${GROUPS},"tukey")`, ISSUE), "#VALUE!", name));
  });

  it("answers #DIV/0! for an empty group, a group of one value it cannot use, or nothing to rank", () => {
    ["GAMESHOWELL.TEST", "DUNN.TEST", "CONOVER.TEST"].forEach((name) => {
      assert.equal(answer(`=${name}(A1:A3,B1:B3)`, [[], [1, 2, 3]]), "#DIV/0!", name);
    });
    assert.equal(answer("=GAMESHOWELL.TEST(A1:A3,B1:B1)", [[1, 2, 3], [4]]), "#DIV/0!");
    assert.equal(answer("=CONOVER.TEST(A1:A1,B1:B1)", [[1], [4]]), "#DIV/0!");
    assert.equal(typeof table("=DUNN.TEST(A1:A1,B1:B1)", [[1], [4]])[1]?.[4], "number");
    ["DUNN.TEST", "CONOVER.TEST"].forEach((name) =>
      assert.equal(
        answer(`=${name}(A1:A2,B1:B2)`, [
          [5, 5],
          [5, 5],
        ]),
        "#DIV/0!",
        name,
      ),
    );
    assert.equal(answer("=NEMENYI.TEST(A1:A1,B1:B1)", [[], []]), "#DIV/0!");
  });

  it("answers #DIV/0! for a Games-Howell pair with no variance in either group, and the pairs that have some", () => {
    const rows = table("=GAMESHOWELL.TEST(A1:A2,B1:B2,C1:C3)", [
      [1, 1],
      [2, 2],
      [1, 2, 4],
    ]);
    assert.deepEqual(rows[1]?.slice(5), [0, "#DIV/0!", "#DIV/0!", "#DIV/0!"]);
    assert.equal(typeof rows[2]?.[8], "number");
  });

  it("scales each Games-Howell pair by its own groups, so a small pair keeps its variance beside a huge group", () => {
    const row = table("=GAMESHOWELL.TEST(A1:A2,B1:B2,C1:C2)", [
      [1, 2],
      [3, 4],
      [1e200, 2e200],
    ])[1];
    assert.ok(isClose(row?.[6], -2 * Math.SQRT2, 1e-12) && isClose(row?.[7], 2, 1e-12), JSON.stringify(row));
  });
});

describe("Games-Howell's means and spread", () => {
  it("keeps a group's spread beside a group far larger, and its mean through a sum that rounds", () => {
    const huge = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [1e200, 1e200],
      [0, 2],
    ])[1];
    assert.ok(isClose(huge?.[5], 1, 1e-12) && isClose(huge?.[6], 1e200, 1e-12) && isClose(huge?.[7], 1, 1e-12), JSON.stringify(huge));
    const large = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [1e100, 1e100],
      [0, 2],
    ])[1];
    assert.ok(isClose(large?.[7], 1, 1e-12), JSON.stringify(large));
    const near = [...Array.from({ length: 9 }, () => 1e15 + 1), ...Array.from({ length: 9 }, () => 1e15 - 1)];
    // Deviations of ±1 about 1e15: se = √((18/17)/18) = √(1/17). pingouin loses digits of it at this size.
    const nearRow = table("=GAMESHOWELL.TEST(A1:A18,B1:B2)", [near, [1e15, 1e15]])[1];
    assert.deepEqual(nearRow?.slice(2, 5), [1e15, 1e15, 0]);
    assert.ok(isClose(nearRow?.[5], Math.sqrt(1 / 17), 1e-12), JSON.stringify(nearRow));
    assert.deepEqual(
      table("=GAMESHOWELL.TEST(A1:A3,B1:B2)", [
        [1e16, -1e16, 3],
        [1, 1],
      ])[1]?.slice(2, 5),
      [1, 1, 0],
    );
  });
});

describe("Games-Howell's tail", () => {
  it("answers a deep tail far past where T squared would overflow, and #NUM! with p 0 for a T past the largest number", () => {
    const deep = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [1e160, 1e160],
      [0, 2],
    ])[1];
    assert.ok(isClose(deep?.[8], (2 / Math.PI) * Math.atan(1e-160), 1e-12), JSON.stringify(deep));
    const past = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [1e300, 1e300],
      [0, 2e-50],
    ])[1];
    assert.ok(isClose(past?.[5], 1e-50, 1e-12) && isClose(past?.[7], 1, 1e-12), JSON.stringify(past));
    assert.deepEqual(
      past?.slice(6, 9).filter((_, at) => at !== 1),
      ["#NUM!", 0],
    );
    // The difference is past the largest number, its T is not: two groups at 1 degree of freedom, p = 2·atan(1/9)/π.
    const wide = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [1e308, 1.5e308],
      [-1e308, -1e308],
    ])[1];
    assert.equal(wide?.[4], "#NUM!");
    // T near the largest number: the inner range passes it, and its tail is 0, not NaN. Relative only.
    const largest = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [1e307, 1e307],
      [0, 2],
    ])[1];
    assert.ok(isClose(largest?.[8], (2 / Math.PI) * Math.atan(1e-307), 1e-12, 0), JSON.stringify(largest));
    // √2·T passes the largest number though T does not.
    const rootTwo = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [1.5e308, 1.5e308],
      [0, 2],
    ])[1];
    assert.ok(isClose(rootTwo?.[8], (2 / Math.PI) * Math.atan(1 / 1.5e308), 1e-12, 0), JSON.stringify(rootTwo));
    assert.ok(isClose(wide?.[6], 9, 1e-12) && isClose(wide?.[8], (2 / Math.PI) * Math.atan(1 / 9), 1e-12), JSON.stringify(wide));
  });
});

describe("Games-Howell at the edges of the number range", () => {
  it("keeps a mean past 2^53, a small value beside large ones that cancel, and an error of the smallest numbers", () => {
    const x = 2 ** 53 - 2;
    // Both means are x exactly, though the sum 3x rounds: diff 0, se √(1/3), T 0, p 1.
    const past = table("=GAMESHOWELL.TEST(A1:A3,B1:B2)", [
      [x - 1, x + 1, x],
      [x, x],
    ])[1];
    assert.deepEqual([past?.[2], past?.[3], past?.[4], past?.[6], past?.[8]], [x, x, 0, 0, 1]);
    assert.ok(isClose(past?.[5], Math.sqrt(1 / 3), 1e-12), JSON.stringify(past));
    const tiny = table("=GAMESHOWELL.TEST(A1:A3,B1:B2)", [
      [1e300, -1e300, 3e-100],
      [0, 0],
    ])[1];
    assert.ok(isClose(tiny?.[2], 1e-100, 1e-12, 0) && isClose(tiny?.[4], 1e-100, 1e-12, 0), JSON.stringify(tiny));
    // Errors of the smallest number and 0: se is that number, T −2 at 1 degree of freedom, p = 2·atan(1/2)/π.
    const m = Number.MIN_VALUE;
    const smallest = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [0, 2 * m],
      [3 * m, 3 * m],
    ])[1];
    assert.deepEqual(smallest?.slice(4, 8), [-2 * m, m, -2, 1]);
    assert.ok(isClose(smallest?.[8], (2 / Math.PI) * Math.atan(1 / 2), 1e-12), JSON.stringify(smallest));
  });

  it("keeps a small mean past sums that overflow, a spread a rounded mean would inflate, and an error below the smallest number", () => {
    const cancelling = table("=GAMESHOWELL.TEST(A1:A5,B1:B2)", [
      [1e308, 1e308, -1e308, -1e308, 5e-100],
      [0, 0],
    ])[1];
    assert.ok(isClose(cancelling?.[2], 1e-100, 1e-12, 0) && isClose(cancelling?.[5], 1e308 / Math.sqrt(5), 1e-12), JSON.stringify(cancelling));
    // [2^52, 2^52 + 1]: the mean 2^52 + 0.5 rounds, the deviations are still ±0.5, so se = 0.5.
    const x = 2 ** 52;
    const rounded = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [x, x + 1],
      [x, x],
    ])[1];
    assert.ok(isClose(rounded?.[5], 0.5, 1e-12) && isClose(rounded?.[7], 1, 1e-12), JSON.stringify(rounded));
    // se = MIN_VALUE/√10 rounds to 0 where shown, but T = −√10 at 4 degrees of freedom.
    const m = Number.MIN_VALUE;
    const below = table("=GAMESHOWELL.TEST(A1:A5,B1:B2)", [
      [-m, 0, 0, 0, m],
      [m, m],
    ])[1];
    assert.ok(isClose(below?.[6], -Math.sqrt(10), 1e-12) && isClose(below?.[7], 4, 1e-12), JSON.stringify(below));
    // Student's two-sided p at 4 degrees of freedom: 1 − x(1 + (1 − x²)/2), x = t/√(t² + 4) = √(10/14).
    const share = Math.sqrt(10 / 14);
    assert.ok(isClose(below?.[8], 1 - share * (1 + (1 - share * share) / 2), 1e-9), JSON.stringify(below));
    // A small value beside ±1e308 that cancel keeps its digits; a T of the smallest number is not rounded to 0.
    const kept = table("=GAMESHOWELL.TEST(A1:A5,B1:B2)", [
      [1e308, 1e308, -1e308, -1e308, 40 * m],
      [0, 0],
    ])[1];
    assert.equal(kept?.[2], 8 * m);
    const tinyT = table("=GAMESHOWELL.TEST(A1:A4,B1:B2)", [
      [2 ** 1023, -(2 ** 1023), 0, 0],
      [2 ** -52, 2 ** -52],
    ])[1];
    assert.equal(tinyT?.[6], -m);
    // se² = MAX² + 2^1996 is past the largest number's rounding boundary: se #NUM!, T 0, p 1.
    const pastLargest = table("=GAMESHOWELL.TEST(A1:A2,B1:B2)", [
      [Number.MAX_VALUE, -Number.MAX_VALUE],
      [2 ** 998, -(2 ** 998)],
    ])[1];
    assert.deepEqual([pastLargest?.[5], pastLargest?.[6], pastLargest?.[8]], ["#NUM!", 0, 1]);
  });
});

describe("constant groups and tied ranks", () => {
  it("gives a group of one value repeated no spread, whatever its sum rounds to", () => {
    assert.deepEqual(
      table("=GAMESHOWELL.TEST(A1:A3,B1:B3)", [
        [0.1, 0.1, 0.1],
        [0.2, 0.2, 0.2],
      ])[1],
      [1, 2, 0.1, 0.2, 0.1 - 0.2, 0, "#DIV/0!", "#DIV/0!", "#DIV/0!"],
    );
  });

  it("decides every value tied by comparing ranks, not by a spread rounding leaves above 0", () => {
    const tied = Array.from({ length: 131075 }, () => 7);
    assert.equal(dunn([tied, tied], null), DIV_ZERO_ERROR);
    assert.equal(conover([tied, tied], null), DIV_ZERO_ERROR);
  });

  it("gives Conover's scale whatever order a group's values come in, and NEMENYI.TEST's diff from exact rank sums", () => {
    const zeros = Array.from({ length: 200000 }, () => 0);
    const twos = Array.from({ length: 25000 }, () => 2);
    assert.deepEqual(conover([[5, ...zeros], [1], [3], twos], null), conover([[...zeros, 5], [1], [3], twos], null));
    // Ten blocks of 17 treatments: 1 and 2 tie at the top in nine, take 17 and 16 in the last; diff is 1/10.
    const rest = Array.from({ length: 15 }, (_, index) => index + 1);
    const blocks = [...Array.from({ length: 9 }, () => [100, 100, ...rest]), [100, 99, ...rest]];
    const answer = nemenyi(blocks);
    assert.equal(Array.isArray(answer) ? answer[1]?.[2] : answer, 0.1);
  });

  it("takes the mean rank difference from exact rank sums, where the mean ranks round to one double", () => {
    // Groups of 262144 and 262145 values: mean ranks 262146 + 1/262144 and 262146 + 1/262145, the difference 1/(262144 · 262145).
    const shared = Array.from({ length: 262142 }, () => 0);
    const samples = [
      [...shared, -1, 2],
      [...shared, -2, 3, 0],
      [1, -3],
    ];
    [dunn(samples, null), conover(samples, null)].forEach((answer) => {
      const row = Array.isArray(answer) ? answer[1] : undefined;
      assert.equal(row?.[2], 1 / (262144 * 262145));
      assert.ok(typeof row?.[3] === "number" && row[3] > 0 && typeof row[4] === "number" && row[4] < 1, JSON.stringify(row));
    });
  });

  it("gives Conover's t as #NUM! and p as 0 where no rank varies within its group, #DIV/0! where two groups then share a mean rank", () => {
    assert.deepEqual(table("=CONOVER.TEST(A1:A2,B1:B1)", [[1, 1], [2]])[1], [1, 2, -1.5, "#NUM!", 0]);
    assert.equal(answer("=CONOVER.TEST(A1:A2,B1:B2,C1:C1)", [[1, 1], [1, 1], [2]]), "#DIV/0!");
  });

  it("answers NEMENYI.TEST's p as 1 over blocks all tied, as scikit-posthocs does", () => {
    assert.deepEqual(
      table("=NEMENYI.TEST(A1:A2,B1:B2)", [
        [5, 5],
        [5, 5],
      ])[1],
      [1, 2, 0, 0, 1],
    );
  });
});

describe("NEMENYI.TEST's ranges and the error cells", () => {
  it("pairs NEMENYI.TEST's ranges by position, leaving out a block with a blank, and refuses ranges of different sizes", () => {
    const full = table("=NEMENYI.TEST(A1:A4,B1:B4,C1:C4)", [
      [1, 2, 1, 1],
      [2, 3, 3, 2],
      [3, 1, 2, 3],
    ]);
    const gapped = spilledBeside("=NEMENYI.TEST(A1:A5,B1:B5,C1:C5)", [
      [1, 2, 3],
      [2, 3, 1],
      [9, "", 9],
      [1, 3, 2],
      [1, 2, 3],
    ]);
    assert.deepEqual(gapped, full);
    assert.equal(
      answer("=NEMENYI.TEST(A1:A3,B1:B2)", [
        [1, 2, 3],
        [1, 2],
      ]),
      "#N/A",
    );
  });

  it("answers the first error cell, and refuses more groups than its integrals allow", () => {
    assert.equal(
      answer("=DUNN.TEST(A1:A3,B1:B3)", [
        [1, "=NA()", 3],
        [4, 5, 6],
      ]),
      "#N/A",
    );
    const groups = Array.from({ length: 13 }, (_, index) => [index, index + 1]);
    assert.equal(answer(`=GAMESHOWELL.TEST(${groups.map((_, index) => `A${index + 1}:B${index + 1}`).join(",")})`, [[0], [1]]), "#ERROR!");
  });
});

// ---------------------------------------------------------------- generated samples

const baseSeed = Number(process.env["POSTHOC_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 25;
/** Each Games-Howell p value is a double integral, so its trials are fewer. */
const GAMES_HOWELL_TRIALS = 8;
const PAIR_FREE = 2;

const sample = (random: Random, size: number): number[] =>
  Array.from({ length: size }, () => Math.round((random() * 20 - 5) * 10 ** pick(random, [0, 1])) / 10 ** pick(random, [0, 1]));
const groupsOf = (random: Random): number[][] => Array.from({ length: 2 + Math.floor(random() * 4) }, () => sample(random, 2 + Math.floor(random() * 9)));

const numberAt = (rows: CellValue[][], row: number, column: number): number => {
  const value = rows[row]?.[column];
  return typeof value === "number" ? value : Number.NaN;
};

/** Each row's values from `from` on, which must agree within 1e-9 wherever both are numbers. */
function assertRowsClose(actual: CellValue[][], expected: CellValue[][], from: number, label: string): void {
  assert.equal(actual.length, expected.length, label);
  expected.slice(1).forEach((row, index) =>
    row.slice(from).forEach((value, column) => {
      const got = actual[index + 1]?.[column + from];
      assert.ok(
        typeof value === "number" ? isClose(got, value, 1e-9, 1e-12) : got === value,
        `${label} [${index + 1},${column + from}]: ${String(got)} vs ${String(value)}`,
      );
    }),
  );
}

describe(`generated samples, sums and ranks (seed ${baseSeed}; rerun with POSTHOC_SEED=${baseSeed})`, () => {
  it("takes Games-Howell's means from exact sums, however the values cancel", () => {
    assert.deepEqual(
      table("=GAMESHOWELL.TEST(A1:A5,B1:B2)", [
        [2 ** 120, 2 ** 60, 5, -(2 ** 60), -(2 ** 120)],
        [1, 1],
      ])[1]?.slice(2, 5),
      [1, 1, 0],
    );
  });

  it("rank tests are unmoved by an increasing change of the values", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const groups = groupsOf(random);
      const moved = groups.map((group) => group.map((value) => Math.exp(value / 10) * 3 + 7));
      ["DUNN.TEST", "CONOVER.TEST"].forEach((name) => {
        const formula = `=${name}(${rangesOf(groups)},"holm")`;
        assertRowsClose(table(formula, moved), table(formula, groups), PAIR_FREE, `${name} ${JSON.stringify(groups)}`);
      });
      const blocks = groups.map((group) => group.slice(0, 2));
      const formula = `=NEMENYI.TEST(${rangesOf(blocks)})`;
      assertRowsClose(
        table(
          formula,
          blocks.map((block) => block.map((value) => value ** 3)),
        ),
        table(formula, blocks),
        PAIR_FREE,
        `NEMENYI ${JSON.stringify(blocks)}`,
      );
    });
  });
});

describe(`generated samples, Games-Howell (seed ${baseSeed}; rerun with POSTHOC_SEED=${baseSeed})`, () => {
  it("Games-Howell's T, df and p are unmoved by a change of scale and shift, its means follow it", () => {
    forTrials(baseSeed + 1, GAMES_HOWELL_TRIALS, (random) => {
      const groups = groupsOf(random);
      const formula = `=GAMESHOWELL.TEST(${rangesOf(groups)})`;
      const [plain, moved] = [
        table(formula, groups),
        table(
          formula,
          groups.map((group) => group.map((value) => value * 4 - 1)),
        ),
      ];
      assertRowsClose(
        moved.map((row) => row.slice(6)),
        plain.map((row) => row.slice(6)),
        0,
        `${JSON.stringify(groups)}`,
      );
      plain.slice(1).forEach((_, index) => assert.ok(isClose(numberAt(moved, index + 1, 2), numberAt(plain, index + 1, 2) * 4 - 1, 1e-9, 1e-9)));
    });
  });

  it("a swapped pair negates its difference and statistic, and keeps its p value", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const groups = groupsOf(random).slice(0, 2);
      const swapped = [groups[1] ?? [], groups[0] ?? []];
      [
        ["DUNN.TEST", 2, 3, 4],
        ["CONOVER.TEST", 2, 3, 4],
        ["GAMESHOWELL.TEST", 4, 6, 8],
      ].forEach(([name, diffAt, statisticAt, pAt]) => {
        if (typeof name !== "string" || typeof diffAt !== "number" || typeof statisticAt !== "number" || typeof pAt !== "number") return;
        const [one, other] = [
          table(`=${name}(A1:A${groups[0]?.length},B1:B${groups[1]?.length})`, groups),
          table(`=${name}(A1:A${swapped[0].length},B1:B${swapped[1].length})`, swapped),
        ];
        if (typeof one[1]?.[pAt] !== "number") return;
        assert.ok(isClose(numberAt(other, 1, diffAt), -numberAt(one, 1, diffAt), 1e-12, 1e-12), `${name} ${JSON.stringify(groups)}`);
        if (typeof one[1]?.[statisticAt] === "number")
          assert.ok(isClose(numberAt(other, 1, statisticAt), -numberAt(one, 1, statisticAt), 1e-12, 1e-12), `${name} statistic ${JSON.stringify(groups)}`);
        else assert.equal(other[1]?.[statisticAt], one[1]?.[statisticAt], `${name} statistic ${JSON.stringify(groups)}`);
        assert.ok(isClose(numberAt(other, 1, pAt), numberAt(one, 1, pAt), 1e-12, 1e-300), `${name} ${JSON.stringify(groups)}`);
      });
    });
  });
});

describe(`generated samples, adjustment (seed ${baseSeed}; rerun with POSTHOC_SEED=${baseSeed})`, () => {
  it("Bonferroni's p is the raw p times the pairs, capped at 1, and every p lies in [0, 1]", () => {
    forTrials(baseSeed + 3, TRIALS, (random) => {
      const groups = groupsOf(random);
      const pairs = (groups.length * (groups.length - 1)) / 2;
      ["DUNN.TEST", "CONOVER.TEST"].forEach((name) => {
        const [raw, bonferroni] = [table(`=${name}(${rangesOf(groups)})`, groups), table(`=${name}(${rangesOf(groups)},"bonferroni")`, groups)];
        if (raw.length === 1) return;
        raw.slice(1).forEach((_, index) => {
          const p = numberAt(raw, index + 1, 4);
          assert.ok(p >= 0 && p <= 1, `${name} p ${p}`);
          assert.ok(isClose(numberAt(bonferroni, index + 1, 4), Math.min(1, p * pairs), 1e-12, 1e-300), `${name} ${JSON.stringify(groups)}`);
        });
      });
    });
  });
});
