import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { saturatedCandidate, saturatedExactly } from "../../src/engine/functions/glm-saturation-math.ts";

const ONES = [1, 1, 1, 1];
const X = [0, 0, 1, 1];
const HALVES_FIT = [0.5, 0];
const EXPONENT_SHIFT = 3;

describe("saturatedExactly", () => {
  it("accepts a fit that gives every group its share exactly", () => {
    const data = { successes: [1, 3, 1, 1], trials: [4, 4, 2, 2], columns: [ONES, X], exponents: [0, 0] };
    assert.equal(saturatedExactly(data, HALVES_FIT), true);
    assert.equal(saturatedExactly({ ...data, successes: [1, 2, 3, 0], trials: [2, 4, 4, 4] }, [0.5, -0.125]), true);
  });

  it("refuses a group a fit misses by the last unit, a group on the edge, and a missing coefficient", () => {
    const data = { successes: [1, 3, 1, 1], trials: [4, 4, 2, 2], columns: [ONES, X], exponents: [0, 0] };
    assert.equal(saturatedExactly(data, [0.5, Number.MIN_VALUE]), false);
    assert.equal(saturatedExactly({ ...data, successes: [0, 0, 1, 1] }, [0, 0.5]), false);
    assert.equal(saturatedExactly({ ...data, successes: [4, 4, 1, 1] }, [1, -0.5]), false);
    assert.equal(saturatedExactly(data, [0.5]), false);
  });

  it("reads beta in the scaled columns' units and x in the user's", () => {
    const scaled = { successes: [1, 3, 3, 3], trials: [4, 4, 4, 4], columns: [ONES, X], exponents: [0, EXPONENT_SHIFT] };
    assert.equal(saturatedExactly(scaled, [0.5, 0.25 * 2 ** EXPONENT_SHIFT]), true);
    assert.equal(saturatedExactly(scaled, [0.5, 0.25]), false);
    assert.equal(saturatedExactly({ ...scaled, exponents: [0, -EXPONENT_SHIFT] }, [0.5, 0.25 * 2 ** -EXPONENT_SHIFT]), true);
  });

  it("takes no rows as saturated, and refuses malformed input", () => {
    assert.equal(saturatedExactly({ successes: [], trials: [], columns: [], exponents: [] }, []), true);
    assert.equal(saturatedExactly({ successes: [1], trials: [], columns: [[1]], exponents: [0] }, [1]), false);
    assert.equal(saturatedExactly({ successes: [Number.NaN], trials: [2], columns: [[1]], exponents: [0] }, [0.5]), false);
    assert.equal(saturatedExactly({ successes: [-1, 3], trials: [2, 2], columns: [[1, 1]], exponents: [0] }, [0.5]), false);
    assert.equal(saturatedExactly({ successes: [3, -1], trials: [2, 2], columns: [[1, 1]], exponents: [0] }, [0.5]), false);
    assert.equal(saturatedExactly({ successes: [0, 2], trials: [0, 4], columns: [[1, 1]], exponents: [0] }, [0.5]), false);
    assert.equal(saturatedExactly({ successes: [1], trials: [2], columns: [[Number.POSITIVE_INFINITY]], exponents: [0] }, [0]), false);
  });

  it("takes beta, else its constant alone, whichever is saturated, and the constant only with a constant column", () => {
    const halves = { successes: [1, 3, 1, 1], trials: [4, 4, 2, 2], columns: [ONES, X], exponents: [0, 0] };
    assert.deepEqual(saturatedCandidate(halves, HALVES_FIT, true), HALVES_FIT);
    assert.deepEqual(saturatedCandidate(halves, [0.5, Number.MIN_VALUE], true), HALVES_FIT);
    assert.equal(saturatedCandidate(halves, [0.5, Number.MIN_VALUE], false), null);
    assert.equal(saturatedCandidate(halves, [0.25, 0], true), null);
    const sloped = { ...halves, successes: [1, 1, 3, 3], trials: [4, 4, 4, 4] };
    assert.deepEqual(saturatedCandidate(sloped, [0.25, 0.5], true), [0.25, 0.5]);
    assert.equal(saturatedCandidate(sloped, [0.25, 0.5 + Number.EPSILON], true), null);
  });
});
