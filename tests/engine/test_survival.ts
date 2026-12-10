// KAPLANMEIER and LOGRANK.TEST: each rule both ways, the formulas end to end, and properties over
// generated samples. Rerun a generated case with SURVIVAL_SEED=<seed>.
//
// The example is #1452's, from statsmodels 0.15.0:
//   python3 -c "from statsmodels.duration.survfunc import SurvfuncRight, survdiff;
//     t=[5,6,6,2,4,4,8,9,3,7]; e=[1,0,1,1,1,0,1,0,1,1]; s=SurvfuncRight(t,e);
//     print(s.surv_times, s.n_risk, s.surv_prob, s.surv_prob_se, s.quantile(0.5));
//     print(survdiff(t,e,[0,0,0,0,0,1,1,1,1,1]))"
// tests/engine/test_survivalReference.ts compares generated cases with statsmodels itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { logRank } from "../../src/engine/functions/logrank-math.ts";
import { kaplanMeier, medianSurvival, riskSteps, type GroupedSubject, type Subject } from "../../src/engine/functions/survival-math.ts";
import { cohortOf, survivalTable } from "../../src/engine/functions/survival-subjects.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas } from "./pandasReference.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const DURATIONS = [5, 6, 6, 2, 4, 4, 8, 9, 3, 7];
const EVENTS = [1, 0, 1, 1, 1, 0, 1, 0, 1, 1];
const GROUPS = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1];
const SHEET: StoredCellValue[][] = DURATIONS.map((duration, at) => [duration, EVENTS[at] ?? 0, GROUPS[at] ?? 0]);

const subjects = (durations: readonly number[], events: readonly number[]): Subject[] =>
  durations.map((duration, at) => ({ duration, event: events[at] === 1 }));
const grouped = (durations: readonly number[], events: readonly number[], groups: readonly number[]): GroupedSubject[] =>
  subjects(durations, events).map(({ duration, event }, at) => ({ duration, event, group: groups[at] ?? 0 }));

const assertClose = (actual: readonly (CellValue | undefined)[], expected: readonly number[]): void => {
  assert.equal(actual.length, expected.length);
  expected.forEach((value, at) => {
    const cell = actual[at];
    assert.ok(typeof cell === "number" && closeToPandas(cell, value), `${String(cell)} vs ${value}`);
  });
};

/** The issue prints eight decimals: each answer within half a unit of the last. */
const EIGHT_DECIMALS = 5e-9;
const assertRounded = (actual: readonly CellValue[], expected: readonly number[]): void =>
  expected.forEach((value, at) => {
    const cell = actual[at];
    assert.ok(typeof cell === "number" && Math.abs(cell - value) <= EIGHT_DECIMALS, `${String(cell)} vs ${value}`);
  });

describe("KAPLANMEIER and LOGRANK.TEST in a sheet", () => {
  it("answers the issue's example", () => {
    const table = spilledBeside("=KAPLANMEIER(A1:A10,B1:B10)", SHEET);
    assert.deepEqual(table[0], ["time", "at_risk", "events", "survival", "std_err"]);
    const column = (at: number): CellValue[] => table.slice(1).map((row) => row[at] ?? "");
    assert.deepEqual(column(0), [2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(column(1), [10, 9, 8, 6, 5, 3, 2]);
    assert.deepEqual(column(2), [1, 1, 1, 1, 1, 1, 1]);
    assertRounded(column(3), [0.9, 0.8, 0.7, 0.58333333, 0.46666667, 0.31111111, 0.15555556]);
    assertRounded(column(4), [0.09486833, 0.12649111, 0.14491377, 0.1610153, 0.16577539, 0.16836175, 0.1385106]);
    assert.deepEqual(spilledBeside('=KAPLANMEIER(A1:A10,B1:B10,,"median")', SHEET), [[6]]);
    const test = spilledBeside("=LOGRANK.TEST(A1:A10,B1:B10,C1:C10)", SHEET);
    assert.deepEqual(
      test.map((row) => row[0]),
      ["chisq", "pvalue"],
    );
    assertClose(
      test.map((row) => row[1]),
      [2.2158898093622117, 0.13659628505403754],
    );
  });
  it("skips each range's first cell with has_header TRUE, and leaves out a subject with a blank cell", () => {
    const sheet: StoredCellValue[][] = [["t", "e", "g"], ...SHEET, ["", 1, 0], [3, "", 1]];
    assert.deepEqual(spilledBeside("=KAPLANMEIER(A1:A13,B1:B13,TRUE)", sheet), spilledBeside("=KAPLANMEIER(A1:A10,B1:B10)", SHEET));
    assert.deepEqual(spilledBeside("=LOGRANK.TEST(A1:A13,B1:B13,C1:C13,TRUE)", sheet), spilledBeside("=LOGRANK.TEST(A1:A10,B1:B10,C1:C10)", SHEET));
  });
  it("refuses ranges of different sizes, bad arguments, and passes on an error cell", () => {
    const answers: [string, string][] = [
      ["=KAPLANMEIER(A1:A10,B1:B9)", "#N/A"],
      ['=KAPLANMEIER(A1:A10,B1:B10,,"mean")', "#VALUE!"],
      ['=KAPLANMEIER(A1:A10,B1:B10,"x")', "#VALUE!"],
      ["=KAPLANMEIER({1,-2},{1,1})", "#NUM!"],
      ['=KAPLANMEIER({1,"2"},{1,1})', "#VALUE!"],
      ["=KAPLANMEIER({1,2},{1,2})", "#VALUE!"],
      ["=KAPLANMEIER({1,2},{1,0.5})", "#VALUE!"],
      ["=LOGRANK.TEST({1,2},{1,1},{0,0})", "#DIV/0!"],
      ["=LOGRANK.TEST({1,2,3},{0,0,0},{0,1,0})", "#DIV/0!"],
      ["=LOGRANK.TEST({1,2},{1,1},{0})", "#N/A"],
    ];
    answers.forEach(([formula, error]) => assert.deepEqual(spilledBeside(formula, SHEET), [[error]], formula));
    const failing: StoredCellValue[][] = [
      [1, 1],
      ["=1/0", "=NA()"],
    ];
    assert.deepEqual(spilledBeside("=KAPLANMEIER(A1:A2,B1:B2)", failing), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=KAPLANMEIER(B1:B2,A1:A2)", failing), [["#N/A"]]);
  });
  it("reads TRUE and FALSE as event flags", () => {
    assert.deepEqual(spilledBeside("=KAPLANMEIER({1,2,3},{TRUE,FALSE,TRUE})", SHEET), spilledBeside("=KAPLANMEIER({1,2,3},{1,0,1})", SHEET));
  });
});

describe("the Kaplan-Meier rules", () => {
  it("has no step without an event: the curve stays at 1 and the median is not reached", () => {
    const steps = kaplanMeier(subjects([1, 2, 3], [0, 0, 0]));
    assert.deepEqual(steps, []);
    assert.equal(medianSurvival(steps), null);
    assert.deepEqual(survivalTable(steps), [["time", "at_risk", "events", "survival", "std_err"]]);
  });
  it("reaches 0 when every subject has the event, its last standard error #DIV/0!", () => {
    const steps = kaplanMeier(subjects([1, 2], [1, 1]));
    assert.deepEqual(
      steps.map(({ survival }) => survival),
      [0.5, 0],
    );
    assert.equal(steps[1]?.stdErr, null);
    const table = survivalTable(steps);
    assert.equal(Array.isArray(table) ? table[2]?.[4] : table, DIV_ZERO_ERROR);
    assert.equal(medianSurvival(steps), 2);
  });
  it("keeps a subject censored at t at risk at t, and stops above 0 when the last time is censored", () => {
    const steps = kaplanMeier(subjects([4, 4, 6], [1, 0, 0]));
    assert.deepEqual(
      steps.map(({ time, atRisk, events }) => [time, atRisk, events]),
      [[4, 3, 1]],
    );
    assert.ok((steps.at(-1)?.survival ?? 0) > 0);
  });
  it("takes the median strictly below one half, deciding an exact half exactly", () => {
    assert.equal(medianSurvival(kaplanMeier(subjects([1, 2, 3, 4], [1, 1, 1, 1]))), 3);
    // statsmodels' log-sum rounds this curve to 0.49999999999999994 at t = 1 and answers 1.
    assert.equal(medianSurvival(kaplanMeier(subjects([0, 1, 2, 3, 1, 1, 2, 1], [1, 1, 1, 1, 1, 1, 1, 0]))), 2);
    assert.equal(medianSurvival([]), null);
  });
  it("counts the subjects at risk of every group at each event time", () => {
    assert.deepEqual(riskSteps(grouped([1, 2, 2, 3], [1, 1, 0, 1], [0, 1, 0, 1]), 2), [
      { time: 1, atRisk: [2, 2], events: [1, 0] },
      { time: 2, atRisk: [1, 2], events: [0, 1] },
      { time: 3, atRisk: [0, 1], events: [0, 1] },
    ]);
    assert.deepEqual(riskSteps([], 1), []);
  });
});

describe("reading the cohort", () => {
  it("numbers groups by first appearance, telling 1 from the text 1", () => {
    const cohort = cohortOf([1, 2, 3], [1, 1, 1], [1, "1", 1]);
    assert.ok(!(cohort instanceof Error) && "groupCount" in cohort);
    assert.equal(cohort.groupCount, 2);
    assert.deepEqual(
      cohort.subjects.map(({ group }) => group),
      [0, 1, 0],
    );
  });
  it("refuses durations below 0, events other than 0 and 1, text durations, and columns of different lengths", () => {
    assert.equal(cohortOf([-1], [1]), NUM_ERROR);
    assert.equal(cohortOf([1], [2]), VALUE_ERROR);
    assert.equal(cohortOf(["1"], [1]), VALUE_ERROR);
    assert.equal(cohortOf([true], [1]), VALUE_ERROR);
    assert.equal(cohortOf([1, 2], [1]), NA_ERROR);
    assert.equal(cohortOf([1], [1], [1, 2]), NA_ERROR);
  });
  it("answers the first error cell in argument order before refusing a value", () => {
    assert.equal(cohortOf([-1, NA_ERROR], [DIV_ZERO_ERROR, 1]), NA_ERROR);
    assert.equal(cohortOf([1, ""], [1, NA_ERROR]), NA_ERROR);
  });
  it("accepts a duration of 0 and leaves out a subject with any blank cell", () => {
    const cohort = cohortOf([0, "", 2], [1, 1, ""]);
    assert.ok(!(cohort instanceof Error) && "subjects" in cohort);
    assert.deepEqual(cohort.subjects, [{ duration: 0, event: true, group: 0 }]);
  });
});

describe("the log-rank rules", () => {
  it("refuses one group, and a test with no event where two groups are at risk", () => {
    assert.equal(logRank(grouped([1, 2], [1, 1], [0, 0]), 1), DIV_ZERO_ERROR);
    assert.equal(logRank(grouped([1, 2], [0, 0], [0, 1]), 2), DIV_ZERO_ERROR);
  });
  it("tests a group of one subject", () => {
    const test = logRank(grouped([1, 2, 3, 4], [1, 1, 1, 1], [0, 0, 0, 1]), 2);
    assert.ok("chisq" in test);
    assert.ok(closeToPandas(test.chisq, 1.7789473684210526));
    assert.ok(closeToPandas(test.pvalue, 0.1822786366693675));
  });
  it("leaves out a group never at risk where more than one subject is", () => {
    const withLonely = logRank(grouped([5, 9, 4, 4, 9, 2], [0, 0, 0, 1, 0, 0], [0, 1, 0, 0, 0, 2]), 3);
    const without = logRank(grouped([5, 9, 4, 4, 9], [0, 0, 0, 1, 0], [0, 1, 0, 0, 0]), 2);
    assert.deepEqual(withLonely, without);
  });
});

const baseSeed = Number(process.env["SURVIVAL_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 200;
const TIMES = [0, 1, 2, 3, 4, 5, 6, 7.5];
const LARGEST = 25;
const MAX_GROUPS = 4;

function generatedSubjects(random: Random, groupCount: number): GroupedSubject[] {
  return Array.from({ length: Math.floor(random() * LARGEST) }, () => ({
    duration: pick(random, TIMES),
    event: random() < 0.6,
    group: Math.floor(random() * groupCount),
  }));
}

/** The first event time where the product of (n - d)/n, in unreduced whole numbers, is below one half. */
function bruteMedian(steps: readonly { time: number; atRisk: number; events: number }[]): number | null {
  const product = { top: 1n, bottom: 1n };
  const found = steps.find(({ atRisk, events }) => {
    product.top *= BigInt(atRisk - events);
    product.bottom *= BigInt(atRisk);
    return 2n * product.top < product.bottom;
  });
  return found?.time ?? null;
}

describe(`survival over generated samples (seed ${baseSeed})`, () => {
  it("falls from at most 1 to at least 0, counts every later subject at risk, and finds the exact median", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const sample = generatedSubjects(random, 1);
      const steps = kaplanMeier(sample);
      steps.forEach((step, at) => {
        assert.ok(step.survival >= 0 && step.survival <= (steps[at - 1]?.survival ?? 1), `seed ${baseSeed}`);
        assert.equal(step.atRisk, sample.filter(({ duration }) => duration >= step.time).length, `seed ${baseSeed}`);
      });
      assert.equal(medianSurvival(steps), bruteMedian(steps), `seed ${baseSeed}`);
    });
  });
  it("answers the same log-rank test whatever the groups' numbers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const groupCount = 2 + Math.floor(random() * (MAX_GROUPS - 1));
      const sample = generatedSubjects(random, groupCount);
      const relabelled = sample.map((subject) => ({ ...subject, group: groupCount - 1 - subject.group }));
      const [test, again] = [logRank(sample, groupCount), logRank(relabelled, groupCount)];
      if (!("chisq" in test) || !("chisq" in again)) return assert.deepEqual(test, again, `seed ${baseSeed}`);
      assert.ok(Math.abs(test.chisq - again.chisq) <= 1e-9 * Math.max(1, test.chisq), `seed ${baseSeed}`);
      assert.ok(test.pvalue >= 0 && test.pvalue <= 1, `seed ${baseSeed}`);
    });
  });
});
