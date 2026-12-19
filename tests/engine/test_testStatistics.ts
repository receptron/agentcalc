// The detail flag and the one-sided alternatives of the hypothesis tests: the spilled statistic,
// p value and df against scipy.stats' result objects (the fixture written by
// tests/tools/generate_test_statistics_reference.py), the argument rules, and properties over
// generated samples. Generated cases print their seed; rerun one with TEST_STATISTICS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { expectReferenceTables, expectTablesCover, isClose } from "./scipyReference.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { testAnswer, testRows } from "../../src/engine/functions/testResult.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const FIXTURE = "test-statistics-reference.json";

describe("against scipy.stats' result objects", () => {
  it("spills every table of the fixture within 1e-9", () => {
    expectReferenceTables(FIXTURE);
  });

  it("covers each test, each alternative, the t-tests' df and the infinite and NaN odds ratios", () => {
    const parts = ["MANNWHITNEY", "WILCOXON", "KS.TEST", "SHAPIRO", "KRUSKAL", "LEVENE", "BARTLETT", "ANOVA.TEST", '"welch"', "FRIEDMAN"];
    expectTablesCover(FIXTURE, [...parts, "FISHER", "TTEST.1SAMP", "T.TEST", '"less"', '"greater"', '"two-sided"'], ["df", "#NUM!", "#DIV/0!"]);
  });
});

const X = [1.1, 2.3, 3.2, 4.8, 5.5, 6.1, 7.4, 8.9];
const Y = [2.5, 3.7, 4.1, 6.6, 7.2, 8.8, 9.5, 10.4];
const Z = [5.2, 6.4, 7.7, 9.9, 11.3, 12.1, 13.8, 14.6];
const answer = (formula: string, columns: number[][] = [X, Y, Z]): CellValue | undefined => valuesOf([formula], columns)[0];
const spill = (formula: string): CellValue[][] =>
  spilledBeside(
    formula,
    X.map((x, row) => [x, Y[row] ?? 0, Z[row] ?? 0]),
  );

describe("the detail flag", () => {
  it("spills statistic and pvalue, with df for the t-tests", () => {
    assert.deepEqual(
      spill('=MANNWHITNEY.TEST(A1:A8,B1:B8,"less",TRUE)').map(([label]) => label),
      ["statistic", "pvalue"],
    );
    assert.deepEqual(
      spill("=T.TEST(A1:A8,B1:B8,2,3,TRUE)").map(([label]) => label),
      ["statistic", "pvalue", "df"],
    );
    assert.deepEqual(
      spill("=KRUSKAL.TEST(A1:A8,B1:B8,C1:C8,TRUE)").map(([label]) => label),
      ["statistic", "pvalue"],
    );
  });

  it("answers the plain p value when FALSE or left out", () => {
    [
      ['=MANNWHITNEY.TEST(A1:A8,B1:B8,"less",FALSE)', '=MANNWHITNEY.TEST(A1:A8,B1:B8,"less")'],
      ["=T.TEST(A1:A8,B1:B8,2,3,FALSE)", "=T.TEST(A1:A8,B1:B8,2,3)"],
      ["=ANOVA.TEST(A1:A8,B1:B8,C1:C8,FALSE)", "=ANOVA.TEST(A1:A8,B1:B8,C1:C8)"],
      ['=LEVENE.TEST(A1:A8,B1:B8,"mean",FALSE)', '=LEVENE.TEST(A1:A8,B1:B8,"mean")'],
    ].forEach(([flagged = "", plain = ""]) => assert.equal(answer(flagged), answer(plain), flagged));
  });

  it("is read as a table inside a formula when written as TRUE", () => {
    assert.equal(answer('=INDEX(MANNWHITNEY.TEST(A1:A8,B1:B8,"less",TRUE),1,2)'), 21);
    assert.ok(isClose(answer("=INDEX(T.TEST(A1:A8,B1:B8,2,1,TRUE),3,2)"), 7));
  });

  it("leaves a last reference a group, as before", () => {
    const columns = [X, Y, [5]];
    assert.equal(answer("=KRUSKAL.TEST(A1:A8,B1:B8,C1)", columns), answer("=KRUSKAL.TEST(A1:A8,B1:B8,C1:C1)", columns));
  });

  it("answers an error for a flag or an alternative it cannot read", () => {
    [
      ['=MANNWHITNEY.TEST(A1:A8,B1:B8,"less","x")', "#VALUE!"],
      ['=MANNWHITNEY.TEST(A1:A8,B1:B8,"sideways")', "#VALUE!"],
      ['=KS.TEST(A1:A8,"norm",{0,1},"less")', "#VALUE!"],
      ['=WILCOXON.TEST(A1:A8,"x")', "#VALUE!"],
      ['=FISHER.TEST({1,2;3,4},"less",1/0)', "#DIV/0!"],
      ["=TTEST.1SAMP(A1:A8,5,3)", "#NUM!"],
      ['=T.TEST(A1:A8,B1:B8,"x",3)', "#VALUE!"],
    ].forEach(([formula = "", expected]) => assert.equal(answer(formula), expected, formula));
  });
  it("reads WILCOXON.TEST's second argument written empty before the detail as left out, and empty text as an alternative it cannot read", () => {
    const pValue = (second: string): CellValue | undefined => answer(`=INDEX(WILCOXON.TEST(A1:A8,${second},TRUE),1,2)`);
    assert.equal(pValue(""), pValue('"two-sided"'));
    assert.equal(typeof pValue(""), "number");
    assert.equal(answer('=WILCOXON.TEST(A1:A8,"")'), "#VALUE!");
  });
});

describe("the statistic cells", () => {
  it("spill NaN as #DIV/0! and an infinite statistic as #NUM!", () => {
    assert.deepEqual(testRows({ statistic: Number.NaN, pvalue: 1 }), [
      ["statistic", DIV_ZERO_ERROR],
      ["pvalue", 1],
    ]);
    assert.deepEqual(testRows({ statistic: -Infinity, pvalue: 0, df: 3 }), [
      ["statistic", NUM_ERROR],
      ["pvalue", 0],
      ["df", 3],
    ]);
    assert.equal(testAnswer(NA_ERROR, true), NA_ERROR);
  });
});

const baseSeed = Number(process.env["TEST_STATISTICS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;

const MIN_SIZE = 3;
const SIZES = 12;

/** A sample of `size` values, or of 3 to 14; whole numbers sometimes, so that ties and the normal paths are reached. */
function sampleOf(random: Random, size = MIN_SIZE + Math.floor(random() * SIZES)): number[] {
  const whole = random() < 0.4;
  return Array.from({ length: size }, () => (whole ? Math.floor(random() * 6) : Math.round(random() * 2000) / 100));
}

/** The answer to `call` with each alternative written last but the detail. */
const byAlternative = (call: (alternative: string) => string, columns: number[][]): (CellValue | undefined)[] =>
  valuesOf(['"two-sided"', '"less"', '"greater"'].map(call), columns);

/** Two-sided is twice the smaller one-sided p wherever the test's null distribution is symmetric. */
function expectTwiceTheSmallerTail(values: (CellValue | undefined)[], label: string): void {
  const [both, less, greater] = values;
  if (typeof both !== "number" || typeof less !== "number" || typeof greater !== "number") return;
  assert.ok(isClose(both, Math.min(1, 2 * Math.min(less, greater)), 1e-12, 1e-15), `${label}: ${both} vs ${less}, ${greater}`);
}

describe(`generated samples (seed ${baseSeed}; rerun with TEST_STATISTICS_SEED=${baseSeed})`, () => {
  it("give a two-sided p twice the smaller one-sided p, for the rank tests and the t-tests", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const first = sampleOf(random);
      const columns = [first, sampleOf(random), sampleOf(random, first.length)];
      const [a, b, c] = columns.map((column, index) => `${"ABC"[index]}1:${"ABC"[index]}${column.length}`);
      const paired = `${a},${c}`;
      const type = pick(random, [2, 3]);
      [
        (word: string) => `=MANNWHITNEY.TEST(${a},${b},${word})`,
        (word: string) => `=WILCOXON.TEST(${a},${word})`,
        (word: string) => `=TTEST.1SAMP(${a},3,${word})`,
        (word: string) => `=T.TEST(${a},${b},${word},${type})`,
        (word: string) => `=T.TEST(${paired},${word},1)`,
      ].forEach((call) => expectTwiceTheSmallerTail(byAlternative(call, columns), `${call('"less"')} ${JSON.stringify(columns)}`));
    });
  });

  it("spill the plain p value as the detail's pvalue, and KS.TEST's D as the larger one-sided D", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const columns = [sampleOf(random), sampleOf(random), sampleOf(random)];
      const spans = columns.map((column, index) => `${"ABC"[index]}1:${"ABC"[index]}${column.length}`).join(",");
      const call = pick(random, ["KRUSKAL.TEST", "LEVENE.TEST", "BARTLETT.TEST", "ANOVA.TEST"]);
      const [plain, detail] = valuesOf([`=${call}(${spans})`, `=INDEX(${call}(${spans},TRUE),2,2)`], columns);
      assert.equal(detail, plain, `${call} ${JSON.stringify(columns)}`);
      const ks = valuesOf(
        ['"two-sided"', '"less"', '"greater"'].map((word) => `=INDEX(KS.TEST(A1:A${columns[0]?.length},B1:B${columns[1]?.length},${word},TRUE),1,2)`),
        columns,
      );
      const [both = 0, less = 0, greater = 0] = ks.map(Number);
      assert.equal(both, Math.max(less, greater), JSON.stringify(columns));
    });
  });
});
