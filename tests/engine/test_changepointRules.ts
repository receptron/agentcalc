// CHANGEPOINTS' rules, both ways: its arguments, the L2 cost, the searches' edges and the sheet's errors; then
// generated properties, which print their seed; rerun them with CHANGEPOINTS_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { amountAllowed, changepointStarts, methodNamed, minSizeAllowed } from "../../src/engine/functions/changepoint-args-math.ts";
import { l2Cost, type SegmentCost } from "../../src/engine/functions/changepoint-cost-math.ts";
import {
  binseg,
  CHANGEPOINT_MAX_STEPS,
  dynp,
  dynpSteps,
  pelt,
  segmentationFits,
  segmentStarts,
  totalCost,
} from "../../src/engine/functions/changepoint-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import type { WorkMeter } from "../../src/engine/workMeter.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["CHANGEPOINTS_SEED"] ?? 1666);
const TIGHT = 1e-9;

describe("CHANGEPOINTS' argument rules", () => {
  it("names a method in any case, and nothing else", () => {
    assert.equal(methodNamed("PELT"), "pelt");
    assert.equal(methodNamed("BinSeg"), "binseg");
    assert.equal(methodNamed("dynp"), "dynp");
    ["", "opt", "pelt ", "window"].forEach((name) => assert.equal(methodNamed(name), null, name));
  });

  it("takes a penalty above 0 for Pelt and a whole count from 0 for the others", () => {
    [0.5, 10, 1e6].forEach((amount) => assert.ok(amountAllowed("pelt", amount), String(amount)));
    [0, -1, Number.NaN, Number.POSITIVE_INFINITY].forEach((amount) => assert.ok(!amountAllowed("pelt", amount), String(amount)));
    [0, 1, 7].forEach((amount) => assert.ok(amountAllowed("binseg", amount) && amountAllowed("dynp", amount), String(amount)));
    [-1, 1.5, Number.NaN].forEach((amount) => assert.ok(!amountAllowed("binseg", amount) && !amountAllowed("dynp", amount), String(amount)));
  });

  it("takes a whole min_size from 1", () => {
    [1, 2, 30].forEach((size) => assert.ok(minSizeAllowed(size), String(size)));
    [0, -2, 2.5, Number.NaN].forEach((size) => assert.ok(!minSizeAllowed(size), String(size)));
  });

  it("fits count changes as ruptures' sanity check does", () => {
    assert.ok(segmentationFits(10, 0, 10) && segmentationFits(10, 4, 2) && segmentationFits(3, 2, 1));
    assert.ok(!segmentationFits(10, 0, 11) && !segmentationFits(10, 5, 2) && !segmentationFits(3, 3, 1));
  });
});

describe("the L2 cost and the searches' edges", () => {
  it("costs a constant segment 0 and a step its squared deviations", () => {
    const cost = l2Cost([5, 5, 5, 8, 8, 8]);
    assert.equal(cost(0, 3), 0);
    assert.equal(cost(0, 6), 13.5);
    assert.equal(totalCost(cost, [3, 6]), 0);
    assert.equal(totalCost(cost, [6]), 13.5);
  });

  it("drops n and counts the starts from 1", () => {
    assert.deepEqual(segmentStarts([30, 70, 100]), [31, 71]);
    assert.deepEqual(segmentStarts([100]), []);
  });

  it("refuses what cannot fit, and Dynp past its budget before it starts", () => {
    const cost = l2Cost([1, 2, 3, 4]);
    assert.equal(pelt(cost, 4, 1, 5), NUM_ERROR);
    assert.equal(binseg(cost, 4, 2, 2), NUM_ERROR);
    assert.equal(dynp(cost, 4, 2, 2), NUM_ERROR);
    const points = 10_000;
    assert.ok(dynpSteps(points, 2) > CHANGEPOINT_MAX_STEPS);
    assert.equal(dynp(l2Cost(Array.from({ length: points }, (_, i) => i % 7)), points, 2, 2), NUM_ERROR);
  });

  it("answers a series that has no change with n alone", () => {
    const flat = l2Cost([4, 4, 4, 4, 4, 4]);
    assert.deepEqual(pelt(flat, 6, 1, 2), [6]);
    assert.deepEqual(dynp(flat, 6, 0, 2), [6]);
    assert.deepEqual(changepointStarts([4, 4, 4, 4, 4, 4], { method: "pelt", amount: 1, minSize: 2 }), []);
  });

  it("stops Binseg early when no segment can be split", () => {
    assert.deepEqual(binseg(l2Cost([1, 1, 9, 9]), 4, 3, 2), NUM_ERROR);
    assert.deepEqual(binseg(l2Cost([1, 1, 9, 9, 9]), 5, 1, 2), [2, 5]);
    assert.deepEqual(binseg(l2Cost([1, 1, 9, 9, 9, 9]), 6, 2, 2), [2, 6]);
  });

  it("refuses arguments the search does not take", () => {
    assert.equal(changepointStarts([1, 2, 3, 4], { method: "pelt", amount: 0, minSize: 2 }), NUM_ERROR);
    assert.equal(changepointStarts([1, 2, 3, 4], { method: "dynp", amount: 1.5, minSize: 2 }), NUM_ERROR);
    assert.equal(changepointStarts([1, 2, 3, 4], { method: "binseg", amount: 1, minSize: 0 }), NUM_ERROR);
  });
});

const STEP_SERIES = [1, 1.2, 0.9, 1.1, 1, 6, 6.2, 5.8, 6.1, 6, 2, 2.1, 1.9, 2.2, 2];

/** What `formula` spills beside `series`, a column from A1. */
const spillOf = (formula: string, series: readonly StoredCellValue[] = STEP_SERIES): CellValue[][] =>
  spilledBeside(
    formula,
    series.map((value) => [value]),
  );

const answerOf = (formula: string, series?: readonly StoredCellValue[]): string => String(spillOf(formula, series)[0]?.[0]);
const Y = `A1:A${STEP_SERIES.length}`;

describe("CHANGEPOINTS in a sheet", () => {
  it("finds the steps by every method, Pelt by default", () => {
    [`=CHANGEPOINTS(${Y}, , 1)`, `=CHANGEPOINTS(${Y}, "pelt", 1)`, `=CHANGEPOINTS(${Y}, "binseg", 2)`, `=CHANGEPOINTS(${Y}, "Dynp", 2, 3)`].forEach((formula) =>
      assert.deepEqual(spillOf(formula), [[6], [11]], formula),
    );
  });

  it("answers #N/A when there is no change", () => {
    assert.equal(answerOf(`=CHANGEPOINTS(${Y}, "pelt", 1000)`), "#N/A");
    assert.equal(answerOf(`=CHANGEPOINTS(${Y}, "dynp", 0)`), "#N/A");
  });

  it("answers #VALUE! for a blank or text point and a method it does not know", () => {
    assert.equal(answerOf(`=CHANGEPOINTS(${Y}, "pelt", 1)`, [...STEP_SERIES.slice(0, 5), "x", ...STEP_SERIES.slice(6)]), "#VALUE!");
    assert.equal(answerOf(`=CHANGEPOINTS(A1:A20, "pelt", 1)`), "#VALUE!");
    assert.equal(answerOf(`=CHANGEPOINTS(${Y}, "window", 1)`), "#VALUE!");
    assert.equal(answerOf(`=CHANGEPOINTS(${Y}, 1, 1)`), "#VALUE!");
  });

  it("answers #NUM! for a penalty, count or min_size it does not take, or one that cannot fit", () => {
    [`"pelt", 0`, `"pelt", -3`, `"binseg", 1.5`, `"dynp", -1`, `"pelt", 1, 0`, `"pelt", 1, 16`, `"dynp", 4, 4`, `"binseg", 8, 2`].forEach((rest) =>
      assert.equal(answerOf(`=CHANGEPOINTS(${Y}, ${rest})`), "#NUM!", rest),
    );
  });

  it("passes an error point on, and refuses more than 10,000 points", () => {
    assert.equal(answerOf(`=CHANGEPOINTS(${Y}, "pelt", 1)`, [1, 2, "=1/0", 4]), "#DIV/0!");
    assert.equal(
      answerOf(
        `=CHANGEPOINTS(A1:A10001, "pelt", 1)`,
        Array.from({ length: 10_001 }, (_, i) => i % 3),
      ),
      "#NUM!",
    );
  });
});

/** Segments of random lengths and levels, with noise. */
function stepSeries(random: Random): number[] {
  const segments = Array.from({ length: 1 + Math.floor(random() * 5) }, () => ({ length: 3 + Math.floor(random() * 20), level: 10 * random() }));
  return segments.flatMap(({ length, level }) => Array.from({ length }, () => level + random() - 0.5));
}

/** The squared deviations from the mean, summed in two passes. */
function twoPassCost(values: readonly number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
}

const isIncreasing = (breakpoints: readonly number[], minSize: number): boolean => breakpoints.every((end, i) => end - (breakpoints[i - 1] ?? 0) >= minSize);

const metered = (run: (meter: (steps: number) => void) => unknown): number => {
  const work = { steps: 0 };
  run((steps) => (work.steps += steps));
  return work.steps;
};

describe(`CHANGEPOINTS' generated properties (seed ${SEED}, rerun with CHANGEPOINTS_SEED=${SEED})`, () => {
  it("costs any segment as the two-pass sum of squared deviations, levels far apart included", () => {
    forTrials(SEED, 300, (random) => {
      const values = stepSeries(random).map((value) => value + pick(random, [0, 1e3, -50, 1e6]));
      const start = Math.floor(random() * (values.length - 1));
      const end = start + 1 + Math.floor(random() * (values.length - start));
      const expected = twoPassCost(values.slice(start, end));
      assert.ok(Math.abs(l2Cost(values)(start, end) - expected) <= TIGHT * Math.max(1, expected), `seed ${SEED}`);
    });
  });

  it("answers breakpoints in order, n last, each segment at least min_size long", () => {
    forTrials(SEED + 1, 60, (random) => {
      const values = stepSeries(random);
      const minSize = pick(random, [1, 2, 3]);
      const cost = l2Cost(values);
      [pelt(cost, values.length, 0.5 + 5 * random(), minSize), binseg(cost, values.length, 2, minSize), dynp(cost, values.length, 1, minSize)]
        .filter((found) => found !== NUM_ERROR)
        .forEach((found) => {
          assert.ok(!isSpreadsheetErrorValue(found) && found.at(-1) === values.length && isIncreasing(found, minSize), `seed ${SEED + 1}`);
        });
    });
  });

  it("costs Dynp no more than Binseg, and Pelt's penalised cost no more than any count's", () => {
    forTrials(SEED + 2, 40, (random) => {
      const values = stepSeries(random);
      const cost = l2Cost(values);
      const penalty = 0.5 + 5 * random();
      const best = pelt(cost, values.length, penalty, 2);
      assert.ok(!isSpreadsheetErrorValue(best), `seed ${SEED + 2}`);
      const penalised = (breakpoints: readonly number[]): number => totalCost(cost, breakpoints) + penalty * breakpoints.length;
      [0, 1, 2, 3].forEach((count) => {
        const exact = dynp(cost, values.length, count, 2);
        const greedy = binseg(cost, values.length, count, 2);
        if (isSpreadsheetErrorValue(exact) || isSpreadsheetErrorValue(greedy)) return;
        if (greedy.length === exact.length) assert.ok(totalCost(cost, exact) <= totalCost(cost, greedy) + TIGHT, `seed ${SEED + 2}`);
        assert.ok(penalised(best) <= penalised(exact) + TIGHT, `seed ${SEED + 2}`);
      });
    });
  });

  it("meters every segment cost each search weighs, Dynp within its bound", () => {
    forTrials(SEED + 3, 30, (random) => {
      const values = stepSeries(random);
      const points = values.length;
      const count = pick(random, [1, 2, 3]);
      const minSize = pick(random, [1, 2, 3]);
      const searches = [
        (cost: SegmentCost, meter: WorkMeter) => dynp(cost, points, count, minSize, meter),
        (cost: SegmentCost, meter: WorkMeter) => binseg(cost, points, count, minSize, meter),
        (cost: SegmentCost, meter: WorkMeter) => pelt(cost, points, 0.5 + 5 * random(), minSize, meter),
      ];
      searches.forEach((search) => {
        const work = { calls: 0, metered: 0 };
        const counted: SegmentCost = (start, end) => ((work.calls += 1), l2Cost(values)(start, end));
        search(counted, (steps) => (work.metered += steps));
        assert.equal(work.metered, work.calls, `seed ${SEED + 3}`);
      });
      assert.ok(metered((meter) => dynp(l2Cost(values), points, count, minSize, meter)) <= dynpSteps(points, count), `seed ${SEED + 3}`);
    });
  });
});
