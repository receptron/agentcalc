// NELSONAALEN and RMST: each rule both ways, the formulas end to end, and properties over generated samples.
// Rerun a generated case with SURVIVAL_HAZARD_SEED=<seed>.
//
// The example, from lifelines 0.30.3 (pandas 2.3.3):
//   python3 -c "from lifelines import NelsonAalenFitter, KaplanMeierFitter; from lifelines.utils import restricted_mean_survival_time as r;
//     t=[1,2,2,3,5,5,7]; e=[1,1,1,0,1,0,1]; n=NelsonAalenFitter().fit(t,e); print(n.cumulative_hazard_, n._cumulative_sq, n.confidence_interval_);
//     k=KaplanMeierFitter().fit(t,e); print(r(k,4,True), r(k,10,True))"
// tests/engine/test_survivalHazardReference.ts compares generated cases with lifelines itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nelsonAalen } from "../../src/engine/functions/nelson-aalen-math.ts";
import { restrictedMean } from "../../src/engine/functions/rmst-math.ts";
import { kaplanMeier, type Subject } from "../../src/engine/functions/survival-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas } from "./pandasReference.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const DURATIONS = [1, 2, 2, 3, 5, 5, 7];
const EVENTS = [1, 1, 1, 0, 1, 0, 1];
const GROUPS = ["a", "b", "a", "b", "a", "b", "a"];
const SHEET: StoredCellValue[][] = DURATIONS.map((duration, at) => [duration, EVENTS[at] ?? 0, GROUPS[at] ?? ""]);

/** lifelines prints six decimals: each answer within half a unit of the last. */
const SIX_DECIMALS = 5e-7;
const assertRounded = (actual: readonly CellValue[], expected: readonly number[]): void => {
  assert.equal(actual.length, expected.length);
  expected.forEach((value, at) => {
    const cell = actual[at];
    assert.ok(typeof cell === "number" && Math.abs(cell - value) <= SIX_DECIMALS, `${String(cell)} vs ${value}`);
  });
};
const column = (table: readonly (readonly CellValue[])[], at: number): CellValue[] => table.slice(1).map((row) => row[at] ?? "");

describe("NELSONAALEN and RMST in a sheet", () => {
  it("answers the example", () => {
    const table = spilledBeside("=NELSONAALEN(A1:A7,B1:B7)", SHEET);
    assert.deepEqual(table[0], ["time", "at_risk", "events", "cumulative_hazard", "variance", "lower_95", "upper_95"]);
    assert.deepEqual(column(table, 0), [1, 2, 5, 7]);
    assert.deepEqual(column(table, 1), [7, 6, 3, 1]);
    assert.deepEqual(column(table, 2), [1, 2, 1, 1]);
    assertRounded(column(table, 3), [0.142857, 0.509524, 0.842857, 1.842857]);
    assertRounded(column(table, 4), [0.020408, 0.088186, 0.199297, 1.199297]);
    assertRounded(column(table, 5), [0.020123, 0.16258, 0.298475, 0.574993]);
    assertRounded(column(table, 6), [1.014153, 1.596844, 2.38013, 5.906376]);
    const [[, short] = [], [, shortVariance] = []] = spilledBeside("=RMST(A1:A7,B1:B7,4)", SHEET);
    assert.equal(short, 3);
    assert.ok(typeof shortVariance === "number" && closeToPandas(shortVariance, 10 / 7), String(shortVariance));
    const [[, mean] = [], [, variance] = []] = spilledBeside("=RMST(A1:A7,B1:B7,10)", SHEET);
    assert.ok(typeof mean === "number" && closeToPandas(mean, 4.333333333333334), String(mean));
    assert.ok(typeof variance === "number" && closeToPandas(variance, 5.936507936507937), String(variance));
  });
  it("adds d/n at tied events with smoothing FALSE", () => {
    const table = spilledBeside("=NELSONAALEN(A1:A7,B1:B7,,FALSE)", SHEET);
    assertRounded(column(table, 3), [1 / 7, 1 / 7 + 2 / 6, 1 / 7 + 2 / 6 + 1 / 3, 1 / 7 + 2 / 6 + 1 / 3 + 1]);
  });
  it("answers a row per group in order of first appearance", () => {
    const table = spilledBeside("=RMST(A1:A7,B1:B7,4,C1:C7)", SHEET);
    assert.deepEqual(
      table.map((row) => row[0]),
      ["group", "a", "b"],
    );
    const forGroup = (label: string): Subject[] => DURATIONS.flatMap((duration, at) => (GROUPS[at] === label ? [{ duration, event: EVENTS[at] === 1 }] : []));
    assert.equal(table[1]?.[1], restrictedMean(forGroup("a"), 4).rmst);
    assert.equal(table[2]?.[2], restrictedMean(forGroup("b"), 4).variance);
  });
});

describe("NELSONAALEN and RMST at the edges", () => {
  it("skips each range's first cell with has_header TRUE, and leaves out a subject with a blank cell", () => {
    const sheet: StoredCellValue[][] = [["t", "e", "g"], ...SHEET, ["", 1, "a"], [3, "", "b"]];
    assert.deepEqual(spilledBeside("=NELSONAALEN(A1:A10,B1:B10,TRUE)", sheet), spilledBeside("=NELSONAALEN(A1:A7,B1:B7)", SHEET));
    assert.deepEqual(spilledBeside("=RMST(A1:A10,B1:B10,4,C1:C10,TRUE)", sheet), spilledBeside("=RMST(A1:A7,B1:B7,4,C1:C7)", SHEET));
  });
  it("answers the header alone with no event, and an RMST of the horizon with none", () => {
    assert.deepEqual(spilledBeside("=NELSONAALEN({1;2},{0;0})", SHEET), [
      ["time", "at_risk", "events", "cumulative_hazard", "variance", "lower_95", "upper_95"],
    ]);
    assert.deepEqual(spilledBeside("=RMST({1;2},{0;0},5)", SHEET), [
      ["rmst", 5],
      ["variance", 0],
    ]);
    assert.deepEqual(spilledBeside("=RMST({1;2},{1;1},0)", SHEET), [
      ["rmst", 0],
      ["variance", 0],
    ]);
  });
});

describe("RMST's arithmetic and argument order", () => {
  it("keeps a small spread far from 0 and a horizon whose square overflows", () => {
    const far = restrictedMean(
      [
        { duration: 100000000, event: true },
        { duration: 100000001, event: true },
      ],
      100000002,
    );
    assert.equal(far.variance, 0.25);
    const wide = restrictedMean(
      [
        { duration: 1, event: true },
        { duration: 2, event: true },
      ],
      1e200,
    );
    assert.deepEqual(wide, { rmst: 1.5, variance: 0.25 });
    const between = restrictedMean(
      [2 ** 52, 2 ** 52 + 1].map((duration) => ({ duration, event: true })),
      2 ** 52 + 1,
    );
    assert.equal(between.variance, 0.25);
    const tall = restrictedMean(
      [0, 0, 0, 1].map((duration, at) => ({ duration, event: at < 3 })),
      2e154,
    );
    assert.ok(closeToPandas(tall.variance / 7.5e307, 1), String(tall.variance));
  });
  it("answers an error cell in durations or events before horizon, and horizon before groups", () => {
    const failing: StoredCellValue[][] = [
      [1, 1, "=NA()"],
      [2, 1, "a"],
    ];
    assert.deepEqual(spilledBeside("=RMST(A1:A2,B1:B2,1/0,C1:C2)", failing), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=RMST(A1:A2,B1:B2,3,C1:C2)", failing), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=RMST(A1:A2,B1:B2,"x",1/0)', failing), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=RMST(C1:C2,B1:B2,1/0)", failing), [["#N/A"]]);
    assert.deepEqual(spilledBeside("=RMST(A1:A2,C1:C2,1/0)", failing), [["#N/A"]]);
    assert.deepEqual(spilledBeside("=RMST(A1:A2,B1:B2,-1,1/0)", failing), [["#NUM!"]]);
    const dividing: StoredCellValue[][] = [
      [1, 1],
      ["=1/0", 1],
    ];
    assert.deepEqual(spilledBeside("=RMST(A1:A2,B1,3)", dividing), [["#N/A"]]);
    assert.deepEqual(spilledBeside("=RMST(A1:A2,B1:B2,3)", dividing), [["#DIV/0!"]]);
    const leftOut: StoredCellValue[][] = [
      [1, 1, "a"],
      [-1, 1, ""],
    ];
    assert.deepEqual(spilledBeside("=RMST(A1:A2,B1:B2,3,C1:C2)", leftOut), [
      ["group", "rmst", "variance"],
      ["a", 1, 0],
    ]);
  });
});

describe("NELSONAALEN and RMST refusals", () => {
  it("refuses ranges of different sizes, bad arguments, and passes on an error cell", () => {
    const answers: [string, string][] = [
      ["=NELSONAALEN(A1:A7,B1:B6)", "#N/A"],
      ['=NELSONAALEN(A1:A7,B1:B7,"x")', "#VALUE!"],
      ['=NELSONAALEN(A1:A7,B1:B7,,"x")', "#VALUE!"],
      ["=NELSONAALEN({1,-2},{1,1})", "#NUM!"],
      ["=NELSONAALEN({1,2},{1,2})", "#VALUE!"],
      ["=RMST(A1:A7,B1:B7,-1)", "#NUM!"],
      ['=RMST(A1:A7,B1:B7,"x")', "#VALUE!"],
      ["=RMST(A1:A7,B1:B7,4,C1:C6)", "#N/A"],
      ["=RMST(H1:H7,I1:I7,4)", "#DIV/0!"],
      ['=RMST({1,"2"},{1,1},4)', "#VALUE!"],
    ];
    answers.forEach(([formula, error]) => assert.deepEqual(spilledBeside(formula, SHEET), [[error]], formula));
    const failing: StoredCellValue[][] = [
      [1, 1],
      ["=1/0", "=NA()"],
    ];
    assert.deepEqual(spilledBeside("=NELSONAALEN(A1:A2,B1:B2)", failing), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=RMST(B1:B2,A1:A2,3)", failing), [["#N/A"]]);
  });
});

const baseSeed = Number(process.env["SURVIVAL_HAZARD_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 200;
const TIMES = [0, 1, 2, 3, 4, 5, 6, 7.5];
const LARGEST = 25;

const generatedSubjects = (random: Random): Subject[] =>
  Array.from({ length: Math.floor(random() * LARGEST) }, () => ({ duration: pick(random, TIMES), event: random() < 0.6 }));

/** The area under the Kaplan-Meier curve up to `horizon`, by a fine left Riemann sum on a grid holding every time. */
function riemannArea(subjects: readonly Subject[], horizon: number): number {
  const steps = kaplanMeier(subjects);
  const survivalAt = (time: number): number => steps.filter((step) => step.time <= time).at(-1)?.survival ?? 1;
  const cuts = [...new Set([0, horizon, ...steps.map(({ time }) => time).filter((time) => time < horizon)])].toSorted((a, b) => a - b);
  return cuts.slice(1).reduce((total, to, at) => total + survivalAt(cuts[at] ?? 0) * (to - (cuts[at] ?? 0)), 0);
}

describe(`survival hazard over generated samples (seed ${baseSeed})`, () => {
  it("grows the cumulative hazard, smoothed at least as much as discrete, inside its interval", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const sample = generatedSubjects(random);
      const [smoothed, discrete] = [nelsonAalen(sample, true), nelsonAalen(sample, false)];
      smoothed.forEach((step, at) => {
        assert.ok(step.cumulativeHazard > (smoothed[at - 1]?.cumulativeHazard ?? 0), `seed ${baseSeed}`);
        assert.ok(step.cumulativeHazard >= (discrete[at]?.cumulativeHazard ?? 0) - 1e-12, `seed ${baseSeed}`);
        assert.ok(step.lower <= step.cumulativeHazard && step.cumulativeHazard <= step.upper, `seed ${baseSeed}`);
        assert.equal(step.atRisk, sample.filter(({ duration }) => duration >= step.time).length, `seed ${baseSeed}`);
      });
    });
  });
  it("keeps RMST between 0 and the horizon, equal to the curve's area, its variance at or above 0", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const sample = generatedSubjects(random);
      const horizon = pick(random, [0, 0.5, 3, 7.5, 10]);
      const { rmst, variance } = restrictedMean(sample, horizon);
      assert.ok(rmst >= 0 && rmst <= horizon + 1e-12, `seed ${baseSeed}`);
      assert.ok(closeToPandas(rmst, riemannArea(sample, horizon)), `seed ${baseSeed}`);
      assert.ok(variance >= -1e-9, `seed ${baseSeed}`);
    });
  });
});
