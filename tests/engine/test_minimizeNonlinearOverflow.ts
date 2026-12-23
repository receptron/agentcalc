// MINIMIZE with constraint LAMBDAs where scipy's reductions overflow: the engine answers #NUM! where scipy stops on
// that overflow, and answers the same rows scaled down.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertLandsOn, spilled } from "./minimizeConstraintsShared.ts";

describe("the search with LAMBDA constraints: overflow in scipy's reductions", () => {
  it("is #NUM! where an equality's reflector overflows, as scipy's status 5, and answers the same rows scaled down", () => {
    const formula = (scale: string): string =>
      `=MINIMIZE(LAMBDA(p,-INDEX(p,1)-INDEX(p,2)-INDEX(p,3)),{0,0,0},-1,1,,,,,,,LAMBDA(p,${scale}*(INDEX(p,2)+INDEX(p,3))))`;
    assert.deepEqual(spilled(formula("1E308")), ["#NUM!"]);
    assert.deepEqual(spilled(formula("1.4E308")), ["#NUM!"]);
    assert.deepEqual(spilled(formula("1E100")), [1, 0, 0, -1, 16]);
  });

  it("is #NUM! where a reflector's update of the row above overflows, as scipy's status 7 or 5, and stops where scipy does scaled down", () => {
    const formula = (scale: string, box: string): string =>
      `=MINIMIZE(LAMBDA(p,-INDEX(p,1)/2048+INDEX(p,1)^2/4096),{0,0,0,0},${box},,,,,,,LAMBDA(p,HSTACK(INDEX(p,2)+${scale}*INDEX(p,4),INDEX(p,3)+3*INDEX(p,4))))`;
    assert.deepEqual(spilled(formula("1E308", ",")), ["#NUM!"]);
    assert.deepEqual(spilled(formula("1E308", "-1,1")), ["#NUM!"]);
    assert.deepEqual(spilled(formula("1E300", ",")), [0, 0, 0, 0, 0, 10]);
  });

  it("is #NUM! where a product forming h overflows though the row's value at the step is small, as scipy's status 4", () => {
    const free = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,((INDEX(p,1)-2^26)^2+(INDEX(p,2)-2^26)^2)/2+INDEX(p,3)*(INDEX(p,3)-2)/4096),{0,0,0},,,,,,,,LAMBDA(p,2^${power}*(INDEX(p,1)-INDEX(p,2))))`;
    const held = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,(INDEX(p,2)-2^26)^2/2+INDEX(p,3)*(INDEX(p,3)-2)/4096),{0,0,0},,,,,,,,LAMBDA(p,2^${power}*(INDEX(p,1)-INDEX(p,2))),LAMBDA(p,INDEX(p,1)-2^26))`;
    assert.deepEqual(spilled(free("998")), ["#NUM!"]);
    assert.deepEqual(spilled(held("998")), ["#NUM!"]);
    // At 2^997 scipy converges (status 0) at x = y = 2^26 with z at 0, short of z = 1; the bound on every order of h's
    // terms refuses it (ledger 0h, one way). At 2^996 the engine stops where scipy does.
    assert.deepEqual(spilled(free("997")), ["#NUM!"]);
    assert.deepEqual(spilled(held("997")), ["#NUM!"]);
    [free("996"), held("996")].forEach((formula) => {
      const [x = Number.NaN, y = Number.NaN, z = Number.NaN] = spilled(formula).map(Number);
      assert.ok(Math.abs(x - 2 ** 26) <= 1e-6 && Math.abs(y - 2 ** 26) <= 1e-6 && Math.abs(z) < 1e-3, formula);
    });
  });

  // scipy's statuses here are the Accelerate build's (see the generator); the OpenBLAS build swaps them.
  it("stops at the start where a backward probe leaves a zero pivot, as scipy does (status 0), and is #NUM! mirrored (status 6)", () => {
    const formula = (sign: string): string =>
      `=MINIMIZE(LAMBDA(p,INDEX(p,1)^2/4096-INDEX(p,1)/2048),{0,0,0,0,0},-1,{1,1,1,1,0},,,,,,,LAMBDA(p,HSTACK(9E307*(INDEX(p,3)${sign}INDEX(p,5))+2E306*INDEX(p,2),INDEX(p,3))))`;
    assert.deepEqual(spilled(formula("-")), [0, 0, 0, 0, 0, 0, 12]);
    assert.deepEqual(spilled(formula("+")), ["#NUM!"]);
  });

  it("is #NUM! where a least-distance column overflows, as scipy's status 4, and answers the row scaled down", () => {
    const formula = (scale: string): string => `=MINIMIZE(LAMBDA(p,INDEX(p,1)-INDEX(p,2)+INDEX(p,2)^2),{0,0},,,,,,,,LAMBDA(p,${scale}*INDEX(p,1)))`;
    assert.deepEqual(spilled(formula("-1.4E308")), ["#NUM!"]);
    assertLandsOn(formula("-1.4E300"), [0, 0.5], -0.25);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,INDEX(p,1)-INDEX(p,2)/2048),{0,0},,,,,,,,LAMBDA(p,-1.4E308*INDEX(p,1)))"), ["#NUM!"]);
  });

  it("is #NUM! where h's terms' sizes overflow when summed in any order, as scipy's status 4 at 2^997; one way at 2^996", () => {
    const formula = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,((INDEX(p,2)-2^26)^2+(INDEX(p,4)-2^26)^2)/2+INDEX(p,5)*(INDEX(p,5)-2)/4096),{0,0,0,0,0},,,,,,,,LAMBDA(p,-2^${power}*(INDEX(p,1)-INDEX(p,2)+INDEX(p,3)-INDEX(p,4))),LAMBDA(p,HSTACK(INDEX(p,1)-2^26,INDEX(p,3)-2^26)))`;
    assert.deepEqual(spilled(formula("997")), ["#NUM!"]);
    // scipy answers at 2^996 (status 0); the bound on every order refuses it, the documented one-way limit.
    assert.deepEqual(spilled(formula("996")), ["#NUM!"]);
    assert.deepEqual(spilled(formula("995")), [67108864, 67108864, 67108864, 67108864, 0, 0, 36]);
  });
});

describe("the search with LAMBDA constraints: overflow in scipy's equality reduction", () => {
  it("is #NUM! where scipy's reduction can rotate a large row onto the step, bounded by their lengths' product", () => {
    const formula = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,(INDEX(p,2)-2^26)^2/2+INDEX(p,3)*(INDEX(p,3)-2)/4096),{0,0,0},,,,,,,,LAMBDA(p,2^${power}*INDEX(p,1)),LAMBDA(p,INDEX(p,1)+INDEX(p,2)-2^26))`;
    // scipy answers at 2^1001 (status 0): one way, as the bound covers every rotation. At 2^995 both stop alike.
    assert.deepEqual(spilled(formula("1001")), ["#NUM!"]);
    assert.deepEqual(spilled(formula("995")), [0, 67108864, 0, 0, 24]);
    const rotated = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,((INDEX(p,5)-2^26)^2+(INDEX(p,6)-2^26)^2)/2+INDEX(p,4)*(INDEX(p,4)-2)/4096),{0,0,0,0,0,0},,,,,,,,LAMBDA(p,2^${power}*INDEX(p,1)),LAMBDA(p,HSTACK(INDEX(p,1)+INDEX(p,2),INDEX(p,3))))`;
    // scipy's status 4 at 2^1001, where its free coordinates' rotation overflows h; status 0 at 2^995, as here.
    assert.deepEqual(spilled(rotated("1001")), ["#NUM!"]);
    assert.deepEqual(spilled(rotated("995")), [0, 0, 0, 0, 67108864, 67108864, 0, 42]);
  });

  it("answers an equality near the largest double as it answers the equality halved, as scipy does (status 0)", () => {
    const formula = (row: string): string =>
      `=MINIMIZE(LAMBDA(p,IF(INDEX(p,1)<0.5,-INDEX(p,1),2^54*(INDEX(p,1)-1)-1)),{0,0,0},,,,,,,,,LAMBDA(p,IF(INDEX(p,1)<0.5,INDEX(p,1)-1,${row})))`;
    assert.deepEqual(spilled(formula("2^1023*(INDEX(p,1)-1)+INDEX(p,2)")), [1, 0, 0, -1, 16]);
    assert.deepEqual(spilled(formula("2^1022*(INDEX(p,1)-1)+0.5*INDEX(p,2)")), [1, 0, 0, -1, 16]);
  });

  it("weighs a large equality over a tiny one below it as it weighs the pair scaled down, as scipy answers both (status 0)", () => {
    const formula = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0,0,0},,,,,,,,,LAMBDA(p,HSTACK(2^${power}*INDEX(p,2),2^(-40)*(INDEX(p,2)+INDEX(p,3)))))`;
    assert.deepEqual(spilled(formula("990")), [0, 0, 0, 0, 8]);
    assert.deepEqual(spilled(formula("980")), [0, 0, 0, 0, 8]);
  });

  it("is #NUM! where the learned curvature's factor carries a row and the step into products past the doubles (scipy's status 4)", () => {
    const vars = "LET(u,INDEX(p,1)-2^28,X,u-2^28,Y,INDEX(p,2)-2^44,z,INDEX(p,3),";
    const formula = (power: string): string =>
      [
        `=MINIMIZE(LAMBDA(p,${vars}IF(u<100,-(2^28+1)*u,IF(Y<1000000,-(2^58)-(2^46)*X-(2^66+2^26)*Y,-(2^92)*(1+z^3-z^4))))),`,
        "{268435456,17592186044416,0},,,,,,,,",
        `LAMBDA(p,${vars}IF(u<100,HSTACK(X,-1),IF(Y<1000000,HSTACK((2^46)*(-(2^47)+X+(2^20+4+2^(-20))*Y),(2^${power})*X),HSTACK(-1,-1))))))`,
      ].join("");
    assert.deepEqual(spilled(formula("979")), ["#NUM!"]);
    // A stated limit: scipy's first multiplier is 1 less an ulp, which its BFGS update amplifies; it fails (status 4)
    // where the engine's exact multiplier of 1 leads to this stop.
    assert.deepEqual(spilled(formula("940")), [536870912, 17592253153280, 0, -4.951760157141521e27, 24]);
  });
});

describe("the search with LAMBDA constraints: overflow in the rank tests and the curvature update", () => {
  it("answers the origin at both scales where the equality rank test's weights and inverse pass the doubles unscaled", () => {
    const large = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,0),{0,0,0,0},,,,,,,,,LAMBDA(p,HSTACK(2^${power}*INDEX(p,2),3*INDEX(p,2)+4*INDEX(p,3)+64*INDEX(p,4),INDEX(p,4))))`;
    assert.deepEqual(spilled(large("1022")), [0, 0, 0, 0, 0, 10]);
    assert.deepEqual(spilled(large("1021")), [0, 0, 0, 0, 0, 10]);
    const tinyBelow = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,0),{0,0,0,0,0},,,,,,,,,LAMBDA(p,HSTACK(INDEX(p,2),2^${power}*(3*INDEX(p,2)+4*INDEX(p,3)+3*INDEX(p,4)+4*INDEX(p,5)),2^(-40)*(3*INDEX(p,4)+4*INDEX(p,5)))))`;
    assert.deepEqual(spilled(tinyBelow("990")), [0, 0, 0, 0, 0, 0, 12]);
    assert.deepEqual(spilled(tinyBelow("970")), [0, 0, 0, 0, 0, 0, 12]);
  });

  it("answers the origin where a row's norm passes the doubles, as scipy does (status 0), and halved", () => {
    const formula = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,0),{0,0,0},,,,,,,,,LAMBDA(p,HSTACK(2^${power}*(1.5*INDEX(p,1)+1.5*INDEX(p,3)),3*INDEX(p,2)-4*INDEX(p,1))))`;
    assert.deepEqual(spilled(formula("1023")), [0, 0, 0, 0, 8]);
    assert.deepEqual(spilled(formula("1022")), [0, 0, 0, 0, 8]);
  });

  it("keeps scipy's damping target as the update's denominator where the damped vector's terms cancel", () => {
    const formula = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,IF(INDEX(p,1)<0.5,-INDEX(p,1),-1-INDEX(p,2)/2048)),{0,0,0},-2,2,,,,,,,LAMBDA(p,IF(INDEX(p,1)<0.5,INDEX(p,3)-1,2^${power}*(INDEX(p,1)-INDEX(p,3)))))`;
    // scipy's status 5 at 2^550, where the update overflows; at 2^40 both stop at the same point (status 0).
    assert.deepEqual(spilled(formula("550")), ["#NUM!"]);
    assert.deepEqual(spilled(formula("40")), [1, 0, 1, -1, 16]);
    // One way under 0lsq: the learned factor's size widens the rank test's rounding allowance past the restricted
    // curvature, where scipy answers (status 0).
    assert.deepEqual(spilled(formula("100")), ["#NUM!"]);
  });

  it("measures the equalities' condition on the rows shifted near 1, as scipy answers both scales (status 0)", () => {
    const formula = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,IF(INDEX(p,1)<0.5,-INDEX(p,1),2^54*(INDEX(p,1)-1)-1)),{0,0,0},,,,,,,,,LAMBDA(p,HSTACK(IF(INDEX(p,1)<0.5,INDEX(p,3),2^${power}*(1.5*(INDEX(p,1)-1+INDEX(p,3)))),1-INDEX(p,1))))`;
    assert.deepEqual(spilled(formula("1023")), [1, 0, 0, -1, 16]);
    assert.deepEqual(spilled(formula("1022")), [1, 0, 0, -1, 16]);
  });

  it("is #NUM! where the equality's reflector carries the inequality row past the doubles, as scipy fails (status 5)", () => {
    const formula = (size: string): string =>
      [
        "=MINIMIZE(LAMBDA(p,IF(INDEX(p,2)<2^(-17)/2,-2^(-17)*(INDEX(p,2)+INDEX(p,3)),-1+2^20*(INDEX(p,2)+INDEX(p,3)-2*2^(-17))-INDEX(p,1)/2048)),{0,0,0},,,,,,,,",
        `LAMBDA(p,IF(INDEX(p,2)<2^(-17)/2,-1,-${size}*(INDEX(p,2)+INDEX(p,3)-2*2^(-17)))),`,
        "LAMBDA(p,IF(INDEX(p,2)<2^(-17)/2,INDEX(p,2)-2^(-17),4*INDEX(p,2)+INDEX(p,3)-5*2^(-17))))",
      ].join("");
    assert.deepEqual(spilled(formula("1.2E308")), ["#NUM!"]);
    // Scaled down, scipy stops at the same point (status 0).
    assert.deepEqual(spilled(formula("1.2E300")), [0, 2 ** -17, 2 ** -17, -1, 24]);
  });

  it("is #NUM! where scipy's triangular solve for the equalities overflows (status 6), and stops alike scaled down (status 0)", () => {
    const formula = (power: string): string =>
      `=MINIMIZE(LAMBDA(p,((INDEX(p,3)-1024)^2+(INDEX(p,4)-1024)^2)/2+INDEX(p,1)*(INDEX(p,1)-2)/4096),{0,0,0,0},,,,,,,,,LAMBDA(p,HSTACK(2^${power}*(INDEX(p,2)+INDEX(p,3)-INDEX(p,4)),INDEX(p,3)-1024,INDEX(p,4)-1024)))`;
    assert.deepEqual(spilled(formula("1015")), ["#NUM!"]);
    assert.deepEqual(spilled(formula("1013")), [0, 0, 1024, 1024, 0, 20]);
  });
});
