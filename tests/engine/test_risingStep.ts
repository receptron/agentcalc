// The coordinate step that raises a likelihood past its rounding, and the work its probes ask for.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MeasuredLikelihood } from "../../src/engine/functions/likelihood-rounding-math.ts";
import { risingStep, type Likelihoods } from "../../src/engine/functions/rising-step-math.ts";

const BOX = { lower: [-10, -10], upper: [10, 10] };
// Sizes 1 down by halves to 2⁻²⁰, each down then up, along one coordinate.
const PROBES_PER_COORDINATE = 42;

/** A likelihood rising along the first coordinate, with a fixed rounding, counting the calls of each kind. */
function counted(rounding: number, likelihood: (x: readonly number[]) => number = (x) => x[0] ?? 0) {
  const calls = { value: 0, measure: 0 };
  const likelihoods: Likelihoods = {
    value: (x) => {
      calls.value += 1;
      return likelihood(x);
    },
    measure: (x): MeasuredLikelihood => {
      calls.measure += 1;
      return { value: likelihood(x), rounding };
    },
  };
  return { calls, likelihoods };
}

describe("a coordinate step rising past rounding", () => {
  it("takes the first step that rises by more than both roundings, the largest first", () => {
    const { likelihoods } = counted(0.1);
    assert.deepEqual(risingStep([0, 0], BOX, likelihoods), [1, 0]);
  });

  it("answers null where every rise is within the roundings", () => {
    const { likelihoods } = counted(1);
    assert.equal(risingStep([0, 0], BOX, likelihoods), null);
  });

  it("asks each probe for its value alone, and for the rounding only where the value could be a gain", () => {
    const rising = counted(0.1);
    risingStep([0, 0], BOX, rising.likelihoods);
    assert.deepEqual(rising.calls, { value: 2, measure: 2 });
    const flat = counted(1);
    risingStep([0, 0], BOX, flat.likelihoods);
    assert.deepEqual(flat.calls, { value: 2 * PROBES_PER_COORDINATE, measure: 1 });
  });

  it("skips a step the box clamps back to where it was, and a value that is not a number", () => {
    const atBound = counted(1);
    risingStep([10, 10], BOX, atBound.likelihoods);
    assert.equal(atBound.calls.value, PROBES_PER_COORDINATE);
    const broken = counted(0, () => Number.NaN);
    assert.equal(risingStep([0, 0], BOX, broken.likelihoods), null);
    assert.equal(broken.calls.measure, 1);
  });
});
