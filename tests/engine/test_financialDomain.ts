// The financial functions' domain limits as pure rules, in both directions: the inputs Excel answers
// and the ones it refuses, boundaries and malformed values included.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { discountVanishes, paymentRefused, periodInRange } from "../../src/engine/annuityChecks.ts";
import { datedCashFlows, referencedCashFlows } from "../../src/engine/cashFlowCells.ts";
import { datedNpv, xnpvRateRefused } from "../../src/engine/cashFlowMath.ts";
import { decliningBalance, doubleDecliningBalance } from "../../src/engine/depreciation.ts";
import { variableDecliningBalance, type VdbArguments } from "../../src/engine/variableDepreciation.ts";
import { acceptsDeclining } from "../../src/engine/functions/french-depreciation.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";

describe("paymentRefused, discountVanishes and periodInRange", () => {
  it("refuse PMT's rate at or below -1 and no periods, and take the rest", () => {
    [
      [-1, 1],
      [-3, 5],
      [-1.0000001, 10],
      [0.02, 0],
      [0, 0],
      [Number.NEGATIVE_INFINITY, 1],
    ].forEach(([rate = 0, nper = 0]) => assert.equal(paymentRefused(rate, nper), true, `${rate} ${nper}`));
    [
      [-0.99, 1],
      [0, 1],
      [0.05, -12],
      [0.05, 0.5],
    ].forEach(([rate = 0, nper = 0]) => assert.equal(paymentRefused(rate, nper), false, `${rate} ${nper}`));
  });

  it("see PV's discount vanish at a rate of -1 or when the power underflows, and not otherwise", () => {
    assert.equal(discountVanishes(-1, 10), true);
    assert.equal(discountVanishes(-0.99, 1000), true);
    assert.equal(discountVanishes(0, 1000), false);
    assert.equal(discountVanishes(-0.99, 100), false);
    assert.equal(discountVanishes(0.1, -1e6), true);
    assert.equal(discountVanishes(0.1, 0), false);
    assert.equal(discountVanishes(Number.NaN, 1), false);
  });

  it("keep a period in [1, nper + 1) that is not a whole number past nper", () => {
    assert.equal(periodInRange(3.9, 3), true);
    assert.equal(periodInRange(3, 29.9), true);
    assert.equal(periodInRange(1.0001, 36), true);
    assert.equal(periodInRange(3.5, 3.5), true);
    assert.equal(periodInRange(4, 3), false);
    assert.equal(periodInRange(1, 0.5), false);
    assert.equal(periodInRange(4.2, 3), false);
    assert.equal(periodInRange(0.99999, 36), false);
    assert.equal(periodInRange(-3, 36), false);
    assert.equal(periodInRange(Number.NaN, 36), false);
  });
});

describe("referencedCashFlows and datedCashFlows", () => {
  it("NPV keeps a reference's numbers in order and leaves out blanks, text and logical values", () => {
    assert.deepEqual(referencedCashFlows([10, "", "hello", true, false, 20]), [10, 20]);
    assert.deepEqual(referencedCashFlows([]), []);
    assert.deepEqual(referencedCashFlows(["", ""]), []);
  });

  it("NPV answers the first error among a reference's cells", () => {
    assert.equal(referencedCashFlows([10, DIV_ZERO_ERROR, NA_ERROR]), DIV_ZERO_ERROR);
    assert.equal(referencedCashFlows(["x", NA_ERROR]), NA_ERROR);
  });

  it("XNPV and XIRR take only numbers: an error first, then the refusal for anything else", () => {
    assert.deepEqual(datedCashFlows([-100, 50, 60], NUM_ERROR), [-100, 50, 60]);
    assert.deepEqual(datedCashFlows([], NUM_ERROR), []);
    assert.equal(datedCashFlows([-100, "", 60], NUM_ERROR), NUM_ERROR);
    assert.equal(datedCashFlows([-100, "x", 60], NUM_ERROR), NUM_ERROR);
    assert.equal(datedCashFlows([-100, true, 60], VALUE_ERROR), VALUE_ERROR);
    assert.equal(datedCashFlows(["x", NA_ERROR], NUM_ERROR), NA_ERROR);
  });
});

describe("XNPV's rate", () => {
  it("takes a positive rate only", () => {
    [0, -0.2036, -1, -5, Number.NaN].forEach((rate) => assert.equal(xnpvRateRefused(rate), true, String(rate)));
    [1e-9, 0.09, 1, 100].forEach((rate) => assert.equal(xnpvRateRefused(rate), false, String(rate)));
    assert.equal(datedNpv(0, [-10000, 2750], [39448, 39508]), NUM_ERROR);
  });
});

describe("decliningBalance's domain", () => {
  it("depreciates nothing at a cost of 0, and still refuses what it refuses", () => {
    assert.equal(decliningBalance(0, 10, 4, 1, 2), 0);
    assert.equal(decliningBalance(0, 10000, 3, 1, 12), 0);
    assert.equal(decliningBalance(0, 10, 4, 0, 2), NUM_ERROR);
    assert.equal(decliningBalance(-1, 10, 4, 1), NUM_ERROR);
  });

  it("counts month whole, and a period below 1 as the first", () => {
    assert.equal(decliningBalance(45, 10, 4, 2, 12.7), decliningBalance(45, 10, 4, 2, 12));
    assert.equal(decliningBalance(135229.88, 42371.69, 5, 0.5), decliningBalance(135229.88, 42371.69, 5, 1));
    assert.equal(decliningBalance(100000, 10000, 5, 1, 0.9), NUM_ERROR);
    assert.equal(decliningBalance(100000, 10000, 5, 1, 13), NUM_ERROR);
  });

  it("takes the period past a fractional life as the partial last one, only with a short first year", () => {
    assert.ok(Math.abs(Number(decliningBalance(100000, 10000, 2.5, 3, 6)) - 8373.8802) < 1e-6);
    assert.ok(Math.abs(Number(decliningBalance(973279, 25039.99, 0.5, 1, 9)) - 60951.41488518749) < 1e-6);
    assert.equal(decliningBalance(100000, 10000, 2.5, 2.7, 6), decliningBalance(100000, 10000, 2.5, 2, 6));
    assert.equal(decliningBalance(973279, 25039.99, 0.5, 1), NUM_ERROR);
    assert.equal(decliningBalance(100000, 10000, 2.5, 4, 6), NUM_ERROR);
  });

  it("refuses a whole life or period of 2^32 years, and answers a long one without stepping through it", () => {
    assert.equal(decliningBalance(100000, 10000, 2 ** 32, 1), NUM_ERROR);
    assert.equal(decliningBalance(100000, 10000, 2 ** 32 - 1, 2 ** 32 - 1), 0);
    assert.ok(decliningBalance(100, 1000, 2 ** 32 - 1, 2 ** 32 - 1) === 0);
  });

  it("answers #NUM! where the rate is no finite number, at a long period too", () => {
    assert.equal(decliningBalance(1e-300, 1e300, 4, 1), NUM_ERROR);
    assert.equal(decliningBalance(1e-300, 1e300, 2 ** 32 - 1, 2 ** 32 - 1), NUM_ERROR);
  });
});

describe("doubleDecliningBalance's domain", () => {
  it("depreciates nothing at a cost of 0 and refuses one below", () => {
    assert.equal(doubleDecliningBalance(0, 10, 4, 1, 2), 0);
    assert.equal(doubleDecliningBalance(0, 0, 5, 2), 0);
    assert.equal(doubleDecliningBalance(-3, 10, 4, 2), NUM_ERROR);
  });
});

describe("variableDecliningBalance's domain", () => {
  const vdb = (overrides: Partial<VdbArguments>) =>
    variableDecliningBalance({ cost: 2400, salvage: 300, life: 10, start: 0, end: 5, factor: 2, noSwitch: false, ...overrides });

  it("takes a factor of 0 as straight line from the start", () => {
    assert.equal(vdb({ factor: 0 }), 1050);
    assert.equal(vdb({ factor: 0, start: 2.5 }), 525);
    assert.equal(vdb({ factor: 0, noSwitch: true }), 0);
    assert.equal(vdb({ factor: -0.5 }), NUM_ERROR);
  });

  it("charges a salvage above the cost in the first period alone", () => {
    assert.equal(vdb({ cost: 300, salvage: 2400 }), -2100);
    assert.equal(vdb({ cost: 0, salvage: 300, life: 3650, end: 1 }), -300);
    assert.equal(vdb({ cost: 300, salvage: 2400, end: 0.5 }), -1050);
    assert.equal(vdb({ cost: 300, salvage: 2400, start: 1 }), 0);
    assert.equal(vdb({ cost: 300, salvage: 2400, noSwitch: true }), 0);
    assert.equal(vdb({ cost: 300, salvage: 2400, end: 11 }), NUM_ERROR);
  });

  it("depreciates nothing for a cost and salvage of 0", () => {
    assert.equal(vdb({ cost: 0, salvage: 0 }), 0);
  });
});

describe("acceptsDeclining", () => {
  const asset = { cost: 10000, purchased: 43831, firstPeriodEnd: 44196, salvage: 1000, period: 1, rate: 0.2, basis: 4 };

  it("takes a life of 3 years or more (1/rate rounded up), and a first period of no days", () => {
    [0.2, 0.25, 0.453, 0.467, 0.05].forEach((rate) => assert.equal(acceptsDeclining({ ...asset, rate }), true, String(rate)));
    assert.equal(acceptsDeclining({ ...asset, firstPeriodEnd: asset.purchased }), true);
  });

  it("refuses a rate of 0, a life of 2 years or less, and purchase after the first period", () => {
    [0, 0.5, 0.75, 2, Number.NaN].forEach((rate) => assert.equal(acceptsDeclining({ ...asset, rate }), false, String(rate)));
    assert.equal(acceptsDeclining({ ...asset, purchased: asset.firstPeriodEnd + 1 }), false);
  });
});

describe("through the engine", () => {
  it("answer the recorded domain limits", () => {
    assert.equal(formulaValue("=PMT(-3,5,100)"), "#NUM!");
    assert.equal(formulaValue("=PV(-0.99,1000,1)"), "#DIV/0!");
    assert.equal(formulaValue("=XNPV(0,{-100,50},{1,2})"), "#NUM!");
    assert.equal(formulaValue("=CUMIPMT(0.3,12,8000,5.1,5,1)"), "#NUM!");
    assert.equal(formulaValue("=CUMIPMT(0.01,36,8000,3,10,0.7)"), "#NUM!");
    assert.equal(formulaValue("=AMORDEGRC(2400,39679,39813,300,1,0,1)"), "#NUM!");
  });
});
