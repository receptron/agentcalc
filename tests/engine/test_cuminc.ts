// CUMINC and GRAY.TEST: the refusals, the edges the references cannot speak to, and properties over generated
// samples. Rerun a generated case with CUMINC_SEED=<seed>. tests/engine/test_cumincReference.ts compares generated
// cases with scikit-survival, lifelines and R cmprsk.
//
// GRAY.TEST's example is R cmprsk 2.2-12's:
//   Rscript -e 'library(cmprsk); x <- cuminc(c(5,6,6,2,4,4,8,9,3,7), c(1,0,2,1,2,0,1,0,1,2), rep(c("a","b"), each=5));
//     print(sprintf("%.17g", x$Tests[1, 1:2]))'

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { competingSteps, type CompetingSubject, type Exit } from "../../src/engine/functions/competing-risks-math.ts";
import { cumulativeIncidence } from "../../src/engine/functions/cuminc-math.ts";
import { grayTest } from "../../src/engine/functions/gray-test-math.ts";
import { kaplanMeier } from "../../src/engine/functions/survival-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas } from "./pandasReference.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const DURATIONS = [5, 6, 6, 2, 4, 4, 8, 9, 3, 7];
const TYPES = [1, 0, 2, 1, 2, 0, 1, 0, 1, 2];
const GROUPS = ["a", "a", "a", "a", "a", "b", "b", "b", "b", "b"];
const SHEET: StoredCellValue[][] = DURATIONS.map((duration, at) => [duration, TYPES[at] ?? 0, GROUPS[at] ?? ""]);
const UNDEFINED = "#DIV/0!";

const subjectsOf = (durations: readonly number[], exits: readonly Exit[], groups?: readonly number[]): CompetingSubject[] =>
  durations.map((duration, at) => ({ duration, exit: exits[at] ?? "censored", group: groups?.[at] ?? 0 }));

describe("CUMINC and GRAY.TEST refuse what they cannot read", () => {
  it("answers each refusal", () => {
    const answers: [string, string][] = [
      ["=CUMINC(A1:A10,B1:B9)", "#N/A"],
      ["=CUMINC({1,-2},{1,1})", "#NUM!"],
      ['=CUMINC({1,"2"},{1,1})', "#VALUE!"],
      ["=CUMINC({1,2},{1,0.5})", "#VALUE!"],
      ["=CUMINC({1,2},{1,-1})", "#VALUE!"],
      ['=CUMINC({1,2},{1,"x"})', "#VALUE!"],
      ["=CUMINC({1,2},{1,1},0)", "#VALUE!"],
      ["=CUMINC({1,2},{1,1},1.5)", "#VALUE!"],
      ['=CUMINC({1,2},{1,1},"x")', "#VALUE!"],
      ['=CUMINC({1,2},{1,1},,,"x")', "#VALUE!"],
      ["=CUMINC(A1:A10,B1:B9,0)", "#N/A"],
      ["=GRAY.TEST(A1:A10,B1:B10,C1:C9)", "#N/A"],
      ["=GRAY.TEST({1,2},{1,2},{0,0})", "#DIV/0!"],
      ["=GRAY.TEST(A1:A10,B1:B10,C1:C10,3)", "#DIV/0!"],
      ["=GRAY.TEST(A1:A10,B1:B10,C1:C10,0)", "#VALUE!"],
    ];
    answers.forEach(([formula, error]) => assert.deepEqual(spilledBeside(formula, SHEET), [[error]], formula));
  });
  it("answers an error cell in the columns before a bad cause", () => {
    const failing: StoredCellValue[][] = [
      [1, 1],
      ["=1/0", "=NA()"],
    ];
    assert.deepEqual(spilledBeside("=CUMINC(A1:A2,B1:B2,0)", failing), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=CUMINC(B1:B2,A1:A2,0)", failing), [["#N/A"]]);
  });
});

describe("CUMINC reads its columns as the survival functions do", () => {
  it("reads TRUE and FALSE as 1 and 0, and skips a header and blank rows", () => {
    assert.deepEqual(spilledBeside("=CUMINC({1,2,3},{TRUE,FALSE,TRUE})", SHEET), spilledBeside("=CUMINC({1,2,3},{1,0,1})", SHEET));
    const headed: StoredCellValue[][] = [
      ["t", "type"],
      [1, 1],
      ["", 2],
      [2, 2],
      [3, 1],
    ];
    assert.deepEqual(spilledBeside("=CUMINC(A1:A5,B1:B5,,,TRUE)", headed), spilledBeside("=CUMINC({1,2,3},{1,2,1})", SHEET));
  });
  it("is the header alone with no event, and has no rows for a group with none", () => {
    assert.deepEqual(spilledBeside("=CUMINC({1,2},{0,0})", SHEET), [
      ["time", "at_risk", "events", "competing", "cumulative_incidence", "variance", "lower_95", "upper_95"],
    ]);
    const grouped = spilledBeside('=CUMINC({1,2,3},{0,1,0},,{"x","y","x"})', SHEET);
    assert.deepEqual(
      grouped.map((row) => row[0]),
      ["group", "y"],
    );
  });
  it("spills the groups in order of first appearance, each its own curve", () => {
    const grouped = spilledBeside("=CUMINC(A1:A10,B1:B10,1,C1:C10)", SHEET);
    const [first, second] = [spilledBeside("=CUMINC(A1:A5,B1:B5)", SHEET), spilledBeside("=CUMINC(A6:A10,B6:B10)", SHEET)];
    assert.deepEqual(grouped, [["group", ...(first[0] ?? [])], ...first.slice(1).map((row) => ["a", ...row]), ...second.slice(1).map((row) => ["b", ...row])]);
  });
});

describe("the cumulative incidence at its edges", () => {
  it("keeps a finite variance where everyone at risk has an event of different causes", () => {
    assert.deepEqual(spilledBeside("=CUMINC({1,1},{1,2})", SHEET)[1]?.slice(0, 6), [1, 2, 1, 1, 0.5, 0.125]);
  });
  it("is exactly 1, with variance 0 and no interval, once everyone still at risk has the cause and no other cause came before", () => {
    const [step] = cumulativeIncidence(subjectsOf([1, 1, 1], ["cause", "cause", "cause"]));
    assert.deepEqual(step, { time: 1, atRisk: 3, events: 3, competing: 0, incidence: 1, variance: 0, lower: null, upper: null });
    const after = spilledBeside("=CUMINC({1,2,3,3,4,4,4},{1,0,1,1,1,1,1})", SHEET).at(-1);
    assert.deepEqual(after?.slice(4), [1, 0, UNDEFINED, UNDEFINED]);
  });
  it("stays 0, with no interval, for a cause that never happens", () => {
    const rows = spilledBeside("=CUMINC({1,2,3},{2,0,3},4)", SHEET).slice(1);
    assert.deepEqual(
      rows.map((row) => row.slice(4)),
      [
        [0, 0, UNDEFINED, UNDEFINED],
        [0, 0, UNDEFINED, UNDEFINED],
      ],
    );
  });
  it("counts a subject censored at an event time at risk there", () => {
    const [step] = cumulativeIncidence(subjectsOf([2, 2, 3], ["cause", "censored", "competing"]));
    assert.equal(step?.atRisk, 3);
    assert.ok(closeToPandas(step?.incidence ?? 0, 1 / 3));
  });
});

const baseSeed = Number(process.env["CUMINC_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 200;
const TIMES = [0, 1, 2, 3, 4, 5, 6, 7.5];
const EXITS: readonly Exit[] = ["censored", "cause", "competing", "cause", "competing"];
const LARGEST = 30;
const MAX_GROUPS = 4;

function generatedSubjects(random: Random, groupCount: number): CompetingSubject[] {
  return Array.from({ length: Math.floor(random() * LARGEST) }, () => ({
    duration: pick(random, TIMES),
    exit: pick(random, EXITS),
    group: Math.floor(random() * groupCount),
  }));
}

/** lifelines' variance summed term by term over the earlier times, Greenwood's term left out where it multiplies 0. */
function directVariances(subjects: readonly CompetingSubject[]): number[] {
  const history: { n: number; d: number; c: number; lagged: number; incidence: number }[] = [];
  const state = { survival: 1, incidence: 0 };
  return competingSteps(subjects, 1).map(({ atRisk: [n = 0], cause: [c = 0], competing: [o = 0] }) => {
    state.incidence += (state.survival * c) / n;
    history.push({ n, d: c + o, c, lagged: state.survival, incidence: state.incidence });
    state.survival *= (n - c - o) / n;
    return history.reduce((total, item) => {
      const gap = state.incidence - item.incidence;
      const greenwood = item.n > item.d ? (gap * gap * item.d) / (item.n * (item.n - item.d)) : 0;
      return total + greenwood + (item.lagged ** 2 * item.c * (item.n - item.c)) / item.n ** 3 - (2 * gap * item.lagged * item.c) / item.n ** 2;
    }, 0);
  });
}

const swapped = (exit: Exit): Exit => {
  if (exit === "censored") return exit;
  return exit === "cause" ? "competing" : "cause";
};

describe(`competing risks over generated samples (seed ${baseSeed})`, () => {
  it("sums the two causes' incidences to 1 - S, and keeps the running variance equal to the direct sum", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const sample = generatedSubjects(random, 1);
      const [ours, theirs] = [cumulativeIncidence(sample), cumulativeIncidence(sample.map((subject) => ({ ...subject, exit: swapped(subject.exit) })))];
      const survival = kaplanMeier(sample.map(({ duration, exit }) => ({ duration, event: exit !== "censored" })));
      const direct = directVariances(sample);
      ours.forEach((step, at) => {
        const total = step.incidence + (theirs[at]?.incidence ?? 0);
        assert.ok(closeToPandas(total, 1 - (survival[at]?.survival ?? 0)), `seed ${baseSeed}`);
        assert.ok(closeToPandas(step.variance, step.incidence === 1 ? 0 : (direct[at] ?? 0)), `seed ${baseSeed}`);
      });
    });
  });
  it("answers the same whatever the order of the rows", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const sample = generatedSubjects(random, 1);
      assert.deepEqual(cumulativeIncidence(sample.toReversed()), cumulativeIncidence(sample), `seed ${baseSeed}`);
    });
  });
  it("answers the same Gray test whatever the groups' numbers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const groupCount = 2 + Math.floor(random() * (MAX_GROUPS - 1));
      const sample = generatedSubjects(random, groupCount);
      const relabelled = sample.map((subject) => ({ ...subject, group: groupCount - 1 - subject.group }));
      const [test, again] = [grayTest(sample, groupCount), grayTest(relabelled, groupCount)];
      if (!("chisq" in test) || !("chisq" in again)) return assert.deepEqual(test, again, `seed ${baseSeed}`);
      assert.ok(Math.abs(test.chisq - again.chisq) <= 1e-9 * Math.max(1, test.chisq), `seed ${baseSeed}`);
      assert.ok(test.pvalue >= 0 && test.pvalue <= 1, `seed ${baseSeed}`);
    });
  });
});

const CMPRSK_TEST = { chisq: 0.3123899437426077, pvalue: 0.57621730999356324 };

/** Each subject's group from its label, in the order `order` lists the labels. */
const labelled = (rows: readonly [number, Exit, string][], order: readonly string[]): CompetingSubject[] =>
  rows.map(([duration, exit, label]) => ({ duration, exit, group: order.indexOf(label) }));

/** `count` subjects of `group` leaving at `duration` by `exit`. */
const repeated = (count: number, duration: number, exit: Exit, group: number): CompetingSubject[] =>
  Array.from({ length: count }, () => ({ duration, exit, group }));

const assertTest = (answer: ReturnType<typeof grayTest>, chisq: number, pvalue: number): void => {
  assert.ok("chisq" in answer, JSON.stringify(answer));
  assert.ok(closeToPandas(answer.chisq, chisq) && closeToPandas(answer.pvalue, pvalue), `${answer.chisq} ${answer.pvalue}`);
};

describe("GRAY.TEST spills its statistic", () => {
  it("spills cmprsk's chisq, pvalue and df beside their names", () => {
    const answer: CellValue[][] = spilledBeside("=GRAY.TEST(A1:A10,B1:B10,C1:C10)", SHEET);
    assert.deepEqual(
      answer.map((row) => row[0]),
      ["chisq", "pvalue", "df"],
    );
    const [chisq, pvalue] = [answer[0]?.[1], answer[1]?.[1]];
    assert.ok(typeof chisq === "number" && closeToPandas(chisq, CMPRSK_TEST.chisq), String(chisq));
    assert.ok(typeof pvalue === "number" && closeToPandas(pvalue, CMPRSK_TEST.pvalue), String(pvalue));
    assert.equal(answer[2]?.[1], 1);
  });
});

// The R values below are cmprsk 2.2-12's cuminc(time, status, group)$Tests for cause 1, printed with %.17g.
describe("GRAY.TEST where cmprsk's sums meet their edges", () => {
  it("keeps c finite once the pooled incidence reaches 1, in either order of the rows", () => {
    assert.deepEqual(spilledBeside("=GRAY.TEST({1,1,2,3},{1,1,1,1},{1,1,2,3})", SHEET).slice(2), [["df", 2]]);
    [
      [1, 1, 2, 3],
      [3, 2, 1, 1],
    ].forEach((order) => {
      const rows: [number, Exit, string][] = order.map((time) => [time, "cause", String(time)]);
      assertTest(grayTest(labelled(rows, ["1", "2", "3"]), 3), 3.399999999999999, 0.18268352405273469);
    });
  });
  it("skips a time without the cause once the pooled incidence is 1 with two groups live, and refuses a cause after it", () => {
    const [times, groups] = ["{1,1,1,1,2,2,3,4}", "{1,1,1,1,2,2,3,4}"];
    const competing = spilledBeside(`=GRAY.TEST(${times},{1,1,1,1,1,1,2,0},${groups})`, SHEET);
    assert.ok(typeof competing[0]?.[1] === "number" && Number.isFinite(competing[0][1]), JSON.stringify(competing));
    assert.deepEqual(competing[2], ["df", 3]);
    assert.deepEqual(spilledBeside(`=GRAY.TEST(${times},{1,1,1,1,1,1,1,1},${groups})`, SHEET), [["#DIV/0!"]]);
  });
  it("answers a nearly degenerate covariance, and refuses a more degenerate one, whatever the groups' order", () => {
    const block = (label: string, size: number): [number, Exit, string][] =>
      Array.from({ length: size }, (): [number, Exit, string][] => [
        [2, "cause", label],
        [3, "censored", label],
      ]).flat();
    const rows = (size: number): [number, Exit, string][] => [[1, "censored", "A"], [1, "cause", "B"], ...block("B", size), ...block("C", size)];
    const orders = [
      ["A", "B", "C"],
      ["C", "B", "A"],
      ["B", "A", "C"],
    ];
    orders.forEach((order) => assertTest(grayTest(labelled(rows(2000), order), 3), 0.00062454720484074922, 0.99968777514990614));
    orders.forEach((order) => assert.deepEqual(grayTest(labelled(rows(4000), order), 3), DIV_ZERO_ERROR, order.join("")));
  });
});

describe("GRAY.TEST's refusals", () => {
  it("refuses a covariance whose terms cancel exactly, which rounding alone leaves non-zero", () => {
    const before = [...repeated(12, 1, "competing", 0), ...repeated(2, 2, "censored", 0)];
    const causeInBoth = [
      ...before,
      ...repeated(1, 3, "cause", 0),
      ...repeated(1, 4, "censored", 0),
      ...repeated(7, 3, "cause", 1),
      ...repeated(1, 4, "censored", 1),
    ];
    const causeInOne = [...before, ...repeated(2, 4, "censored", 0), ...repeated(8, 3, "cause", 1)];
    assert.deepEqual(grayTest(causeInBoth, 2), DIV_ZERO_ERROR);
    assert.deepEqual(grayTest(causeInOne, 2), DIV_ZERO_ERROR);
  });
  it("refuses past its work limit, and an absent cause before that", () => {
    const groups = (count: number, exit: Exit): CompetingSubject[] => Array.from({ length: count }, (_unused, at) => ({ duration: at + 1, exit, group: at }));
    assert.ok("chisq" in grayTest(groups(99, "cause"), 99));
    assert.deepEqual(grayTest(groups(100, "cause"), 100), NUM_ERROR);
    assert.deepEqual(grayTest(groups(100, "competing"), 100), DIV_ZERO_ERROR);
  });
});

describe("GRAY.TEST once the pooled incidence reaches 1", () => {
  it("refuses a cause once the pooled incidence is 1, whether its running sum lands on 1 or an ulp short", () => {
    const blocks = (group: number): CompetingSubject[][] => [
      [...repeated(5, 1, "cause", group), ...repeated(2, 1, "censored", group), ...repeated(1, 3, "cause", group)],
      [...repeated(29, 2, "cause", group), ...repeated(1, 4, "censored", group)],
      [...repeated(41, 2, "cause", group), ...repeated(1, 4, "censored", group)],
    ];
    [
      [0, 1, 2],
      [1, 2, 0],
    ].forEach((order) => {
      const subjects = order.flatMap((block, group) => blocks(group)[block] ?? []);
      assert.deepEqual(grayTest(subjects, 3), DIV_ZERO_ERROR, order.join(""));
    });
  });
  it("refuses a cause once the pooled incidence is 1 whatever order its many groups' shares are summed in", () => {
    const [small, smallCount] = [6, 51];
    const subjects = (numbered: (group: number) => number): CompetingSubject[] => [
      ...Array.from({ length: smallCount }, (_unused, group) => [
        ...repeated(small - 2, 1, "cause", numbered(group)),
        ...repeated(2, 1, "censored", numbered(group)),
        ...repeated(1, 4, "censored", numbered(group)),
      ]).flat(),
      ...repeated(220, 2, "cause", numbered(smallCount)),
      ...repeated(1, 3, "cause", numbered(smallCount)),
    ];
    assert.deepEqual(
      grayTest(
        subjects((group) => group),
        smallCount + 1,
      ),
      DIV_ZERO_ERROR,
    );
    assert.deepEqual(
      grayTest(
        subjects((group) => smallCount - group),
        smallCount + 1,
      ),
      DIV_ZERO_ERROR,
    );
  });
});

describe("GRAY.TEST's other answers", () => {
  it("keeps cmprsk's pooled incidence where it passes 1 by more than its rounding, and answers as cmprsk", () => {
    const rows: [number, Exit, string][] = [1, 1, 1, 1, 1, 2, 2, 3, 4].map((time) => [time, "cause", String(time)]);
    assertTest(grayTest(labelled(rows, ["1", "2", "3", "4"]), 4), 8.9553671459973874, 0.029890228304343514);
  });
  it("answers a covariance whose last time's c terms cancel exactly, as the closed form 2d(3n - 1)/(3n - d) does", () => {
    const [size, events] = [16000, 15999];
    const subjects = [
      ...repeated(events, 1, "cause", 0),
      ...repeated(size - events, 2, "censored", 0),
      ...repeated(size, 2, "censored", 1),
      ...repeated(size, 2, "censored", 2),
    ];
    assertTest(grayTest(subjects, 3), (2 * events * (3 * size - 1)) / (3 * size - events), 0);
  });
  it("answers a negative statistic, as cmprsk does, where its tie correction leaves the covariance indefinite", () => {
    const rows: [number, Exit, string][] = [
      ...Array.from({ length: 9 }, (): [number, Exit, string] => [1, "competing", "A"]),
      [3, "censored", "A"],
      [2, "cause", "B"],
      [2, "cause", "B"],
      [2, "cause", "B"],
    ];
    assertTest(grayTest(labelled(rows, ["A", "B"]), 2), -74.558823529413033, 1);
  });
  it("reads a header and blank rows as CUMINC does, and a bad cause before groups of another length", () => {
    const headed: StoredCellValue[][] = [["t", "type", "g"], ...SHEET.slice(0, 4), ["", 1, "a"], ...SHEET.slice(4)];
    assert.deepEqual(spilledBeside("=GRAY.TEST(A1:A12,B1:B12,C1:C12,,TRUE)", headed), spilledBeside("=GRAY.TEST(A1:A10,B1:B10,C1:C10)", SHEET));
    assert.deepEqual(spilledBeside("=GRAY.TEST({1,2},{1,2},{1},0)", SHEET), [["#VALUE!"]]);
  });
});
