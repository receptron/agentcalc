// NORM.INV and DIST's "ppf" as location + scale · z (#310), the sum rounded once only where the product overflows.
// mpmath references are in test_inverseSubnormalTarget.ts and its generator's LOCATION_SCALE_EDGE_CASES; the
// assertions labelled engine snapshots pin what the engine gives where it differs from those references.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { locationPlusScaled } from "../../src/engine/functions/location-scale-math.ts";
import { distributionValue } from "../../src/engine/functions/distribution-fit-families.ts";

const LARGEST = Number.MAX_VALUE;

describe("locationPlusScaled", () => {
  it("is location + scale · z, rounded as written, where the product is finite", () => {
    assert.equal(locationPlusScaled(0.1, 3, 0.7), 0.1 + 3 * 0.7);
    assert.equal(locationPlusScaled(-1, LARGEST, 1), LARGEST);
    assert.ok(Object.is(locationPlusScaled(-0, 1, -0), -0));
    assert.equal(locationPlusScaled(Number.MIN_VALUE, 1, 0), Number.MIN_VALUE);
    assert.equal(locationPlusScaled(0, Number.MIN_VALUE, 1), Number.MIN_VALUE);
    // Rounded twice, product then sum: the product's last bit, kept by a sum rounded once, is lost.
    const product = (1 + 2 ** -52) * (1 + 2 ** -51);
    assert.equal(locationPlusScaled(-1, 1 + 2 ** -52, 1 + 2 ** -51), product - 1);
    assert.notEqual(product - 1, 3 * 2 ** -52 + 2 ** -103);
  });

  it("brings back a sum below the largest double where only the product overflows", () => {
    assert.equal(locationPlusScaled(-LARGEST, LARGEST, 2), LARGEST);
    assert.equal(locationPlusScaled(LARGEST, LARGEST / 2, -4), -LARGEST);
  });

  it("keeps the product's lost bits where the location cancels it", () => {
    assert.equal(locationPlusScaled(-LARGEST, LARGEST, 1 + 2 ** -52), LARGEST * 2 ** -52);
  });

  it("is infinite where the sum is past the largest double, or z is", () => {
    assert.equal(locationPlusScaled(LARGEST, LARGEST, 3), Number.POSITIVE_INFINITY);
    assert.equal(locationPlusScaled(LARGEST, LARGEST, -40), Number.NEGATIVE_INFINITY);
    assert.equal(locationPlusScaled(Number.MIN_VALUE, LARGEST, -1.5), Number.NEGATIVE_INFINITY);
    assert.equal(locationPlusScaled(-LARGEST, 1, Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    assert.equal(locationPlusScaled(LARGEST, 1, Number.NEGATIVE_INFINITY), Number.NEGATIVE_INFINITY);
  });

  it("keeps the plain sum for an infinite z", () => {
    assert.equal(locationPlusScaled(0, Number.MIN_VALUE, Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    assert.equal(locationPlusScaled(0, Number.MIN_VALUE, Number.NEGATIVE_INFINITY), Number.NEGATIVE_INFINITY);
    assert.equal(locationPlusScaled(0, Number.MIN_VALUE, 3), 3 * Number.MIN_VALUE);
  });

  it("passes NaN through", () => {
    [
      [Number.NaN, LARGEST, 2],
      [1, LARGEST, Number.NaN],
      // 0 · ∞: the infinite z keeps the plain sum, where a sum of products would drop the zero scale's term.
      [1, 0, Number.POSITIVE_INFINITY],
    ].forEach(([location, scale, z]) => assert.ok(Number.isNaN(locationPlusScaled(location, scale, z)), `${location}, ${scale}, ${z}`));
  });
});

describe("DIST's ppf", () => {
  it("answers a support's infinite ends at the smallest scale", () => {
    const parameters = { shapes: [], loc: 0, scale: Number.MIN_VALUE };
    assert.equal(distributionValue("ppf", "norm", parameters, 0), Number.NEGATIVE_INFINITY);
    assert.equal(distributionValue("ppf", "norm", parameters, 1), Number.POSITIVE_INFINITY);
  });
});

describe("NORM.INV and NORMINV", () => {
  it("is #NUM! where the answer is past the largest double", () => {
    ["=NORM.INV(1E-300,1E308,1E308)", "=NORMINV(0.999,1E308,1E308)", '=DIST("norm",1E-300,{1E308,1E308},"ppf")'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("engine snapshots, not references: #NUM! or one of the largest doubles within z's error of the largest double", () => {
    assert.equal(formulaValue("=NORM.INV(0.03,1E308,1.4875067220227E308)"), "#NUM!");
    assert.equal(formulaValue("=NORM.INV(0.05,1E308,1.7008766549322E308)"), -1.7976931348623127e308);
  });

  it("matches mpmath at the largest double where z is exact: the largest double, and #NUM! just past it", () => {
    assert.equal(formulaValue('=DIST("truncnorm",1,{0,1.5,-5.45686513768416E305,1.2021E308},"ppf")'), Number.MAX_VALUE);
    assert.equal(formulaValue('=DIST("truncnorm",1,{0,1.91,-1.12306865137684E307,1E308},"ppf")'), "#NUM!");
  });

  it("keeps its argument errors", () => {
    ["=NORM.INV(0,1E308,1E308)", "=NORM.INV(1,-1E308,1E308)", "=NORM.INV(0.01,1E308,0)", "=NORM.INV(0.01,1E308,-1E308)", "=NORMINV(-0.5,0,1)"].forEach(
      (formula) => assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("is unchanged where sd · z is finite", () => {
    assert.equal(formulaValue("=NORM.INV(0.3,5,2)"), 5 + 2 * Number(formulaValue("=NORM.S.INV(0.3)")));
  });
});
