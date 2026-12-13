// NORMAL.TEST, SKEW.TEST, KURT.TEST, FLIGNER.TEST, MOOD.TEST, ANSARI.TEST, BRUNNERMUNZEL.TEST,
// COCHRANQ.TEST, TREND.TEST, MANTELHAENSZEL.TEST, WHITE.TEST, RESET.TEST and GOLDFELDQUANDT.TEST, which
// Excel does not have. Checked against scipy and statsmodels (fixtures/more-tests-reference.json, from
// tests/tools/generate_more_tests_reference.py), the argument rules both ways, the pure rules, and
// generated properties. Generated cases print their seed; rerun one with MORE_TESTS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { expectTable, isClose, summaryCases } from "./summaryTable.ts";
import { kurtosisTest, normalTest, skewTest } from "../../src/engine/functions/dagostino-math.ts";
import { ansari, fligner, mood } from "../../src/engine/functions/scale-tests-math.ts";
import { brunnerMunzel } from "../../src/engine/functions/brunner-munzel-math.ts";
import { cochranQ, mantelHaenszel, trendTest } from "../../src/engine/functions/table-association-tests-math.ts";
import type { TestOutcome } from "../../src/engine/functions/testResult.ts";
import { DIV_ZERO_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// The issue pins statistics and p values to 1e-12; summaryTable's absolute floor covers p values
// statsmodels takes as 1 − cdf, which keep no more digits than that.
const PINNED = 1e-12;
const cases = summaryCases("more-tests-reference.json");
const NAMES = [
  "NORMAL",
  "SKEW",
  "KURT",
  "FLIGNER",
  "MOOD",
  "ANSARI",
  "BRUNNERMUNZEL",
  "COCHRANQ",
  "TREND",
  "MANTELHAENSZEL",
  "WHITE",
  "RESET",
  "GOLDFELDQUANDT",
];

describe("against scipy and statsmodels", () => {
  it("answers every case of the fixture to 1e-12", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected, PINNED));
  });

  it("covers every function, each alternative, too few values, and the exact and normal Ansari-Bradley", () => {
    NAMES.forEach((name) =>
      assert.ok(
        cases.some(({ formula }) => formula.startsWith(`=${name}.TEST(`)),
        name,
      ),
    );
    ["two-sided", "less", "greater"].forEach((word) =>
      assert.ok(
        cases.some(({ formula }) => formula.includes(`"${word}"`)),
        word,
      ),
    );
    assert.ok(cases.some(({ expected }) => expected[0]?.[0] === "#N/A"));
    assert.ok(cases.some(({ formula }) => formula.startsWith("=ANSARI.TEST(A1:A60")));
    assert.ok(cases.some(({ formula }) => formula.startsWith("=ANSARI.TEST(A1:A3,")));
  });
});

const only = (code: string): CellValue[][] => [[code]];
const column = (values: readonly StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const SAMPLE = column([2.1, 3.4, 1.9, 5.6, 4.4, 3.3, 2.8, 6.1, 4.0, 3.7]);
const PAIRS: StoredCellValue[][] = [
  [1.2, 3.1],
  [2.5, 0.4],
  [3.1, 5.9],
  [0.7, 2.2],
  [1.9, 7.5],
  [2.2, -1.3],
];

describe("the sample tests' arguments", () => {
  it("answers the p value alone, or with TRUE the statistic and p value", () => {
    const [table, p] = [spilledBeside("=NORMAL.TEST(A1:A10,TRUE)", SAMPLE), spilledBeside("=NORMAL.TEST(A1:A10)", SAMPLE)];
    assert.deepEqual(
      table.map((row) => row[0]),
      ["statistic", "pvalue"],
    );
    assert.deepEqual(p, [[table[1]?.[1] ?? ""]]);
  });

  it("is #N/A below 8 values for NORMAL.TEST and SKEW.TEST and below 5 for KURT.TEST, and answers at them", () => {
    assert.deepEqual(spilledBeside("=NORMAL.TEST(A1:A7)", SAMPLE), only("#N/A"));
    assert.deepEqual(spilledBeside("=SKEW.TEST(A1:A7)", SAMPLE), only("#N/A"));
    assert.deepEqual(spilledBeside("=KURT.TEST(A1:A4)", SAMPLE), only("#N/A"));
    ["=NORMAL.TEST(A1:A8)", "=SKEW.TEST(A1:A8)", "=KURT.TEST(A1:A5)"].forEach((formula) =>
      assert.equal(typeof spilledBeside(formula, SAMPLE)[0]?.[0], "number", formula),
    );
  });

  it("passes an error cell or an error option through, and is #VALUE! for a word it does not know", () => {
    const failed = SAMPLE.map((row, index) => (index === 3 ? ["=1/0"] : row));
    assert.deepEqual(spilledBeside("=SKEW.TEST(A1:A10)", failed), only("#DIV/0!"));
    assert.deepEqual(spilledBeside("=KURT.TEST(A1:A10,NA())", SAMPLE), only("#N/A"));
    assert.deepEqual(spilledBeside('=MOOD.TEST(A1:A6,B1:B6,"sideways")', PAIRS), only("#VALUE!"));
    assert.deepEqual(spilledBeside('=FLIGNER.TEST(A1:A6,B1:B6,"mode")', PAIRS), only("#VALUE!"));
  });

  it("is #DIV/0! where scipy answers NaN: no spread, or too few values to rank", () => {
    assert.deepEqual(spilledBeside("=NORMAL.TEST(A1:A10)", column(Array.from({ length: 10 }, () => 4))), only("#DIV/0!"));
    assert.deepEqual(spilledBeside("=MOOD.TEST(A1:A1,B1:B1)", PAIRS), only("#DIV/0!"));
    assert.deepEqual(spilledBeside("=BRUNNERMUNZEL.TEST(A1:A1,B1:B6)", PAIRS), only("#DIV/0!"));
  });
});

describe("the table tests' arguments", () => {
  const TABLE: StoredCellValue[][] = [
    [12, 9, 7, 3],
    [4, 8, 11, 15],
    [0, 1, 2, 3],
  ];

  it("reads TREND.TEST's scores as one number per column: another count #N/A, text #VALUE!", () => {
    assert.equal(typeof spilledBeside("=TREND.TEST(A1:D2,A3:D3)", TABLE)[0]?.[0], "number");
    assert.deepEqual(spilledBeside("=TREND.TEST(A1:D2,A3:C3)", TABLE), only("#N/A"));
    assert.deepEqual(spilledBeside("=TREND.TEST(A1:D2,A3:D3)", [...TABLE.slice(0, 2), [0, "x", 2, 3]]), only("#VALUE!"));
  });

  // statsmodels' Breslow-Day solves a quadratic whose leading term is 1 − r, so it answers NaN there.
  it("is #DIV/0! for the equal-odds test when the pooled odds ratio is exactly 1, as statsmodels answers NaN", () => {
    const rows = spilledBeside("=MANTELHAENSZEL.TEST(A1:D2)", [
      [2, 1, 1, 2],
      [1, 2, 2, 1],
    ]);
    assert.deepEqual(rows.slice(0, 3), [
      ["pooled odds ratio", 1],
      ["statistic", 0],
      ["pvalue", 1],
    ]);
    assert.deepEqual(rows.slice(3), [
      ["equal odds statistic", "#DIV/0!"],
      ["equal odds pvalue", "#DIV/0!"],
    ]);
  });

  it("is #N/A for strata that are not four counts wide, #NUM! for a negative count", () => {
    assert.deepEqual(spilledBeside("=MANTELHAENSZEL.TEST(A1:C2)", TABLE), only("#N/A"));
    assert.deepEqual(
      spilledBeside("=MANTELHAENSZEL.TEST(A1:D2)", [
        [1, 2, 3, -4],
        [5, 6, 7, 8],
      ]),
      only("#NUM!"),
    );
    assert.deepEqual(
      spilledBeside("=COCHRANQ.TEST(A1:D2)", [
        [1, 0, 1, -1],
        [0, 1, 1, 0],
      ]),
      only("#NUM!"),
    );
  });
});

const REGRESSION_ROWS: StoredCellValue[][] = Array.from({ length: 24 }, (_, row) => [
  2 + 0.5 * row + (row % 3) * 0.7 * (1 + row / 8),
  row,
  ((row * 7) % 11) / 3,
]);

// Three rows on a line whose values do not sum exactly in binary, then three on a curve.
const straightThenCurved = (bend: number): StoredCellValue[][] => [1, 2, 3, 4, 5, 6].map((x) => [x <= 3 ? 0.1 * x + 0.7 + (x === 2 ? bend : 0) : x * x, x]);

describe("the regression tests' arguments", () => {
  it("is #NUM! for a RESET power below 2, and for a sort column outside x", () => {
    assert.deepEqual(spilledBeside("=RESET.TEST(A1:A24,B1:C24,1)", REGRESSION_ROWS), only("#NUM!"));
    assert.deepEqual(spilledBeside("=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,3)", REGRESSION_ROWS), only("#NUM!"));
    assert.deepEqual(spilledBeside("=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,0)", REGRESSION_ROWS), only("#NUM!"));
  });

  it("is #NUM! for a power, sort column, split or drop that is not a whole number, as statsmodels refuses them", () => {
    [
      "=RESET.TEST(A1:A24,B1:C24,2.5)",
      "=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,1.5)",
      "=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,,10.5)",
      "=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,,10,2.5)",
    ].forEach((formula) => assert.deepEqual(spilledBeside(formula, REGRESSION_ROWS), only("#NUM!"), formula));
    [
      "=RESET.TEST(A1:A24,B1:C24,2)",
      "=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,2)",
      "=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,,10,2)",
      "=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,,0.4,0.1)",
    ].forEach((formula) => assert.equal(typeof spilledBeside(formula, REGRESSION_ROWS)[0]?.[1], "number", formula));
  });

  it("is #VALUE! for an alternative it does not know, #NUM! for a part with no residual degrees of freedom", () => {
    assert.deepEqual(spilledBeside('=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,,,,"up")', REGRESSION_ROWS), only("#VALUE!"));
    assert.deepEqual(spilledBeside("=GOLDFELDQUANDT.TEST(A1:A24,B1:C24,,3)", REGRESSION_ROWS), only("#NUM!"));
  });

  it("is #NUM! when the rows before the split fit perfectly, exactly or within rounding, and answers once they do not", () => {
    assert.deepEqual(spilledBeside("=GOLDFELDQUANDT.TEST(A1:A6,B1:B6,,3)", straightThenCurved(0)), only("#NUM!"));
    assert.equal(typeof spilledBeside("=GOLDFELDQUANDT.TEST(A1:A6,B1:B6,,3)", straightThenCurved(0.05))[0]?.[1], "number");
  });

  it("spills labelled rows, F with use_f adding the denominator's degrees of freedom", () => {
    assert.deepEqual(
      spilledBeside("=WHITE.TEST(A1:A24,B1:C24)", REGRESSION_ROWS).map((row) => row[0]),
      ["LM statistic", "LM p-value", "F-statistic", "F p-value"],
    );
    assert.deepEqual(
      spilledBeside("=RESET.TEST(A1:A24,B1:C24,3,TRUE)", REGRESSION_ROWS).map((row) => row[0]),
      ["statistic", "pvalue", "df", "df_denom"],
    );
  });
});

const statisticOf = (outcome: TestOutcome): number => (typeof outcome === "object" && "statistic" in outcome ? outcome.statistic : Number.NaN);
const pOf = (outcome: TestOutcome): number => (typeof outcome === "object" && "pvalue" in outcome ? outcome.pvalue : Number.NaN);

describe("the pure rules", () => {
  it("D'Agostino's tests: their minimum counts both ways, and #DIV/0! for no spread", () => {
    const values = [3, 1, 4, 1, 5, 9, 2, 6];
    assert.deepEqual(normalTest(values.slice(0, 7)), NA_ERROR);
    assert.ok(Number.isFinite(statisticOf(skewTest(values, "two-sided"))));
    assert.deepEqual(skewTest(values.slice(0, 7), "two-sided"), NA_ERROR);
    assert.ok(Number.isFinite(statisticOf(kurtosisTest(values.slice(0, 5), "less"))));
    assert.deepEqual(kurtosisTest(values.slice(0, 4), "less"), NA_ERROR);
    assert.deepEqual(normalTest(Array.from({ length: 9 }, () => 2)), DIV_ZERO_ERROR);
  });

  it("the scale tests: empty or one-group input has no answer; distinct scales give a small p", () => {
    assert.deepEqual(fligner([[1, 2, 3]], "median"), DIV_ZERO_ERROR);
    assert.deepEqual(fligner([[1, 2, 3], []], "median"), DIV_ZERO_ERROR);
    assert.deepEqual(ansari([], [1, 2], "two-sided"), DIV_ZERO_ERROR);
    assert.deepEqual(mood([1], [2], "two-sided"), DIV_ZERO_ERROR);
    const narrow = Array.from({ length: 30 }, (_, index) => (index % 7) / 10 + index / 1000);
    const wide = narrow.map((value) => value * 40 - 5);
    assert.ok(pOf(ansari(narrow, wide, "two-sided")) < 1e-3);
    assert.ok(pOf(mood(narrow, wide, "two-sided")) < 1e-3);
    assert.ok(pOf(fligner([narrow, wide], "median")) < 1e-3);
  });

  it("Brunner-Munzel: fewer than two values has no answer; separated samples give a small p", () => {
    assert.deepEqual(brunnerMunzel([1], [2, 3], "two-sided"), DIV_ZERO_ERROR);
    // Samples that do not overlap leave no variance: scipy answers an infinite statistic and a NaN p.
    assert.deepEqual(brunnerMunzel([-5.94, -2.39, -5.58, -2.61], [-2.24, 6.74, 7.11, 7.48, -1.51, -2.15], "two-sided"), DIV_ZERO_ERROR);
    // x below y: scipy's "less" is the alternative that x tends to be smaller.
    assert.ok(pOf(brunnerMunzel([1, 2, 3, 4, 5, 6.5], [6, 8, 9.5, 10, 11, 12.5], "less")) < 1e-3);
    assert.ok(pOf(brunnerMunzel([1, 2, 3, 4, 5, 6.5], [6, 8, 9.5, 10, 11, 12.5], "greater")) > 0.5);
  });

  it("the table tests: no variation has no answer; a perfect trend gives a small p", () => {
    assert.deepEqual(
      cochranQ([
        [1, 1],
        [0, 0],
      ]),
      DIV_ZERO_ERROR,
    );
    assert.deepEqual(trendTest([[3, 3, 3]], null), DIV_ZERO_ERROR);
    assert.ok(
      pOf(
        trendTest(
          [
            [40, 30, 10, 2],
            [2, 10, 30, 40],
          ],
          null,
        ),
      ) < 1e-10,
    );
    const rows = mantelHaenszel(
      [
        [10, 5, 5, 10],
        [12, 4, 6, 9],
      ],
      false,
    );
    assert.ok(Array.isArray(rows) && rows.length === 5);
  });
});

const baseSeed = Number(process.env["MORE_TESTS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 30;
const TOLERANCE = 1e-9;

const draw = (random: Random, count: number, scale = 1): number[] => Array.from({ length: count }, () => Math.round((random() - 0.5) * 2000 * scale) / 100);

describe(`generated data (seed ${baseSeed}; rerun with MORE_TESTS_SEED=${baseSeed})`, () => {
  // The scale is a power of two, so every value, and every distance from a centre, scales exactly and
  // no tie is broken by rounding.
  it("a positive power-of-two scale leaves K², the scale tests and Brunner-Munzel unchanged", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach((_, trial) => {
      const [x, y] = [draw(random, 8 + Math.floor(random() * 30)), draw(random, 3 + Math.floor(random() * 30), 2)];
      const scale = 2 ** (Math.floor(random() * 6) - 3);
      const moved = (values: number[]): number[] => values.map((value) => value * scale);
      const same = (left: TestOutcome, right: TestOutcome, what: string): void =>
        assert.ok(
          isClose(pOf(right), pOf(left), TOLERANCE, TOLERANCE) || (Number.isNaN(pOf(left)) && Number.isNaN(pOf(right))),
          `${what} trial ${trial}: ${pOf(left)} vs ${pOf(right)}`,
        );
      same(normalTest(x), normalTest(moved(x)), "normal");
      same(fligner([x, y], "median"), fligner([moved(x), moved(y)], "median"), "fligner");
      same(mood(x, y, "two-sided"), mood(moved(x), moved(y), "two-sided"), "mood");
      same(ansari(x, y, "two-sided"), ansari(moved(x), moved(y), "two-sided"), "ansari");
      same(brunnerMunzel(x, y, "two-sided"), brunnerMunzel(moved(x), moved(y), "two-sided"), "brunner-munzel");
    });
  });

  it("swapping the samples negates Brunner-Munzel's statistic and Mood's z and keeps the two-sided p", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach((_, trial) => {
      const [x, y] = [draw(random, 3 + Math.floor(random() * 20)), draw(random, 3 + Math.floor(random() * 20))];
      [brunnerMunzel, mood].forEach((test) => {
        const [forward, backward] = [test(x, y, "two-sided"), test(y, x, "two-sided")];
        if (!Number.isFinite(statisticOf(forward))) return assert.deepEqual(backward, forward, `trial ${trial}`);
        assert.ok(isClose(-statisticOf(backward), statisticOf(forward), TOLERANCE, TOLERANCE), `trial ${trial}`);
        assert.ok(isClose(pOf(backward), pOf(forward), TOLERANCE, TOLERANCE), `trial ${trial}`);
      });
    });
  });
});

describe(`generated data (seed ${baseSeed}; rerun with MORE_TESTS_SEED=${baseSeed})`, () => {
  it("reordering Cochran's treatments or reversing the trend's columns keeps the p value", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: TRIALS }).forEach((_, trial) => {
      const table = Array.from({ length: 6 + Math.floor(random() * 10) }, () => Array.from({ length: 4 }, () => (random() < 0.5 ? 1 : 0)));
      const q = cochranQ(table);
      assert.ok(isClose(pOf(cochranQ(table.map((row) => row.toReversed()))), pOf(q), TOLERANCE, TOLERANCE) || Number.isNaN(pOf(q)), `trial ${trial}`);
      const counts = [0, 1].map(() => Array.from({ length: 4 }, () => Math.floor(random() * 30) + 1));
      const trend = pOf(trendTest(counts, null));
      assert.ok(
        isClose(
          pOf(
            trendTest(
              counts.map((row) => row.toReversed()),
              null,
            ),
          ),
          trend,
          TOLERANCE,
          TOLERANCE,
        ),
        `trial ${trial}`,
      );
    });
  });

  it("scaling y leaves WHITE.TEST, RESET.TEST and GOLDFELDQUANDT.TEST unchanged", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: TRIALS / 3 }).forEach((_, trial) => {
      const rows = Array.from({ length: 30 }, (_row, index): StoredCellValue[] => [
        Math.round((index + random() * 8 * (1 + index / 10)) * 100) / 100,
        index,
        Math.round(random() * 1000) / 100,
      ]);
      const factor = 0.25 + random() * 4;
      const scaled = rows.map(([y, ...x]) => [Number(y) * factor, ...x]);
      ["=WHITE.TEST(A1:A30,B1:C30)", "=RESET.TEST(A1:A30,B1:C30)", "=GOLDFELDQUANDT.TEST(A1:A30,B1:C30,1)"].forEach((formula) => {
        const [base, moved] = [spilledBeside(formula, rows), spilledBeside(formula, scaled)];
        base.forEach((row, r) => assert.ok(isClose(moved[r]?.[1], Number(row[1]), TOLERANCE, TOLERANCE), `${formula} trial ${trial} row ${r}`));
      });
    });
  });
});
