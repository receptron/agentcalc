// Running totals, added left to right. Generated checks: rerun with RUNNING_TOTALS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runningTotals } from "../../src/engine/runningTotals.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const baseSeed = Number(process.env["RUNNING_TOTALS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_LISTS = 300;
const LONGEST_LIST = 12;
const SPECIAL_CHANCE = 0.2;
const SPAN = 200;
const SPECIAL = [0, -0, 0.1, 0.2, 1e308, -1e308, 5e-324, Number.NaN, Infinity, -Infinity];

describe("runningTotals", () => {
  it("is each value's total with the values before it", () => {
    assert.deepEqual(runningTotals([]), []);
    assert.deepEqual(runningTotals([3]), [3]);
    assert.deepEqual(runningTotals([1, 2, 3, -4]), [1, 3, 6, 2]);
    assert.deepEqual(runningTotals([0.1, 0.2]), [0.1, 0.1 + 0.2]);
    assert.deepEqual(runningTotals([1e308, 1e308, -1e308]), [1e308, Infinity, Infinity]);
    assert.deepEqual(runningTotals([1, Number.NaN, 2]), [1, Number.NaN, Number.NaN]);
  });

  it(`adds in order, one value at a time, over generated lists (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_LISTS }).forEach(() => {
      const values = Array.from({ length: Math.floor(random() * LONGEST_LIST) }, () =>
        random() < SPECIAL_CHANCE ? pick(random, SPECIAL) : (random() - 0.5) * SPAN,
      );
      const totals = runningTotals(values);
      const message = `seed ${baseSeed}: ${JSON.stringify(values)}`;
      assert.equal(totals.length, values.length, message);
      totals.forEach((total, index) => assert.ok(Object.is(total, (index === 0 ? 0 : (totals[index - 1] ?? 0)) + (values[index] ?? 0)), message));
    });
  });
});
