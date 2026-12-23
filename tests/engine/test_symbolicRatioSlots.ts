// The partial-fraction attempts of one antiderivative: equal ratios worked once, a ratio worked only while fewer than
// a fixed number of other distinct ratios were offered (a declined reading's included), a failed denominator not again.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fraction, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { offerDeclined, ratioSlots, workedOnce } from "../../src/engine/functions/symbolic-ratio-slots.ts";

const poly = (...coefficients: number[]): RationalPolynomial => coefficients.map((c) => fraction(BigInt(c)));
const MAX = 2;
const ONE = poly(1);
const over = (top: RationalPolynomial, bottom: RationalPolynomial) => ({ top, bottom });

/** Works `ratio` in `slots`, counting the calls of the work. */
function counted(slots: ReturnType<typeof ratioSlots<string>>, ratio: ReturnType<typeof over>, answer: string | null, calls: { count: number }) {
  return workedOnce(slots, ratio, MAX, () => {
    calls.count += 1;
    return answer;
  });
}

describe("symbolic-ratio-slots", () => {
  it("works each ratio once and answers it again from the slot", () => {
    const [slots, calls] = [ratioSlots<string>(), { count: 0 }];
    assert.equal(counted(slots, over(ONE, poly(0, 1)), "LN", calls), "LN");
    assert.equal(counted(slots, over(ONE, poly(0, 1)), "other", calls), "LN");
    assert.equal(calls.count, 1);
  });

  it("works at most MAX distinct ratios, a declined offer taking a slot", () => {
    const [slots, calls] = [ratioSlots<string>(), { count: 0 }];
    offerDeclined(slots, over(poly(0, 1), poly(0, 1)));
    assert.equal(counted(slots, over(ONE, poly(1, 1)), "a", calls), "a");
    assert.equal(counted(slots, over(ONE, poly(2, 1)), "b", calls), null);
    assert.equal(calls.count, 1);
  });

  it("lets a kept reading of a ratio a declined one offered take that same slot", () => {
    const [slots, calls] = [ratioSlots<string>(), { count: 0 }];
    offerDeclined(slots, over(ONE, poly(0, 1)));
    offerDeclined(slots, over(ONE, poly(1, 1)));
    assert.equal(counted(slots, over(ONE, poly(0, 1)), "LN", calls), "LN");
    assert.equal(counted(slots, over(ONE, poly(2, 1)), "c", calls), null);
  });

  it("does not work a denominator in x again once it failed, but does a constant one", () => {
    const [slots, calls] = [ratioSlots<string>(), { count: 0 }];
    assert.equal(counted(slots, over(ONE, poly(1, 0, 1, 0, 1)), null, calls), null);
    assert.equal(counted(slots, over(poly(0, 1), poly(1, 0, 1, 0, 1)), "never", calls), null);
    assert.equal(calls.count, 1);
    const constant = ratioSlots<string>();
    assert.equal(counted(constant, over(ONE, poly(2)), null, calls), null);
    assert.equal(counted(constant, over(poly(0, 1), poly(2)), "x", calls), "x");
  });
});
