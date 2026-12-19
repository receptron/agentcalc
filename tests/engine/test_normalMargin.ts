// CONFIDENCE.NORM's margin (#303): z(alpha/2) · sd / √n, with the half of a subnormal alpha taken from its exact log
// and sd divided by √n first only where the product overflows. mpmath pins are in test_inverseSubnormalTarget.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { closeTo } from "./closeness.ts";
import { marginOverSize, normalMargin, upperHalfCritical } from "../../src/engine/functions/normal-margin-math.ts";
import { normalUpperQuantile } from "../../src/engine/functions/distribution-math.ts";

const RELATIVE_TOLERANCE = 1e-12;
const LARGEST = Number.MAX_VALUE;
// Odd numbers of smallest doubles: half of 3 rounds up to 2, half of 5 down to 2.
const ODD_UNITS = [3, 5];

describe("upperHalfCritical", () => {
  it("is normalUpperQuantile of the half wherever halving is exact", () => {
    [0.05, 0.5, 1e-300, 2 ** -1021, 6 * Number.MIN_VALUE, 2 * Number.MIN_VALUE].forEach((alpha) =>
      assert.ok(Object.is(upperHalfCritical(alpha), normalUpperQuantile(alpha / 2)), String(alpha)),
    );
  });

  it("is finite at the smallest double, whose half rounds to 0", () => {
    assert.ok(Number.isFinite(upperHalfCritical(Number.MIN_VALUE)));
    assert.ok(!Number.isFinite(normalUpperQuantile(Number.MIN_VALUE / 2)));
  });

  it("lies strictly between its neighbours' critical values where the half rounds up or down", () => {
    ODD_UNITS.forEach((units) => {
      const alpha = units * Number.MIN_VALUE;
      const z = upperHalfCritical(alpha);
      assert.ok(z < upperHalfCritical(alpha - Number.MIN_VALUE) && z > upperHalfCritical(alpha + Number.MIN_VALUE), `${units} units: ${z}`);
    });
  });
});

describe("marginOverSize", () => {
  const double = (scale: number): number => 2 * scale;

  it("divides the product by √size where the product is finite", () => {
    assert.equal(marginOverSize(double, 3, 4), 3);
    assert.equal(marginOverSize(double, Number.MIN_VALUE, 4), Number.MIN_VALUE);
  });

  it("divides sd by √size first only where the product overflows", () => {
    assert.equal(marginOverSize(double, LARGEST, 4), LARGEST);
    assert.equal(marginOverSize(double, LARGEST, 1), Number.POSITIVE_INFINITY);
  });

  it("passes a NaN reach through", () => {
    assert.ok(Number.isNaN(marginOverSize(() => Number.NaN, 1, 4)));
  });
});

describe("normalMargin", () => {
  it("is the product over √n for ordinary arguments", () => {
    assert.equal(normalMargin(0.05, 2.5, 50), (normalUpperQuantile(0.025) * 2.5) / Math.sqrt(50));
  });

  it("is infinite where the margin itself is past the largest double", () => {
    assert.equal(normalMargin(0.05, LARGEST, 1), Number.POSITIVE_INFINITY);
  });
});

describe("CONFIDENCE.NORM and CONFIDENCE", () => {
  it("answers the issue's formulas", () => {
    closeTo(Number(formulaValue("=CONFIDENCE.NORM(0.05,1E308,100)")), 1.9599639845400541e307, RELATIVE_TOLERANCE, "huge sd");
    closeTo(Number(formulaValue("=CONFIDENCE(5E-324,1,4)")), 19.24270416778367, RELATIVE_TOLERANCE, "smallest alpha");
  });

  it("is #NUM! where the margin is past the largest double", () => {
    assert.equal(formulaValue("=CONFIDENCE.NORM(0.05,1E308,1)"), "#NUM!");
  });

  it("answers #NUM! where the margin is just past the largest double, and a margin just below it within a unit", () => {
    // mpmath: 1.7976931348623147e308, one unit below; sd / √n and the product round once each.
    assert.equal(formulaValue("=CONFIDENCE.NORM(0.031,1.44348210402641E308,3)"), 1.797693134862315e308);
    assert.equal(formulaValue("=CONFIDENCE.NORM(0.084,1.47130708578854E308,2)"), "#NUM!");
  });

  it("lands one unit from the nearest double for a few subnormal alphas whose half rounds", () => {
    assert.equal(formulaValue("=CONFIDENCE.NORM(3.045999999998E-311,1,1)"), 37.712958984091976);
  });

  it("keeps its argument errors", () => {
    ["=CONFIDENCE.NORM(0,1,4)", "=CONFIDENCE.NORM(1,1,4)", "=CONFIDENCE.NORM(0.05,0,4)", "=CONFIDENCE.NORM(0.05,-1,4)", "=CONFIDENCE.NORM(0.05,1,0.5)"].forEach(
      (formula) => assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });
});
