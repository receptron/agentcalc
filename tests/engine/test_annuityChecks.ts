// The checks around the annuity functions and NPV: any type but 0 is 1, IPMT / PPMT's period lies in
// 1…nper, NPV ignores what is no number among the values written directly, an argument's error is
// the answer, and no answer is ever infinite or NaN (it used to leave the cell empty).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { annuityAnswer, paymentTiming, periodInRange } from "../../src/engine/annuityChecks.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { computeIpmt, computePmt, computePpmt } from "../../src/engine/financial-math.ts";
import { seededRandom } from "./seededRandom.ts";

describe("annuityChecks", () => {
  it("reads any type but 0 as 1", () => {
    assert.equal(paymentTiming(0), 0);
    assert.equal(paymentTiming(1), 1);
    assert.equal(paymentTiming(2), 1);
    assert.equal(paymentTiming(-1), 1);
  });

  it("keeps a period in [1, nper + 1)", () => {
    assert.equal(periodInRange(1, 10), true);
    assert.equal(periodInRange(10, 10), true);
    assert.equal(periodInRange(10.9, 10), true);
    assert.equal(periodInRange(0.99999, 10), false);
    assert.equal(periodInRange(0, 10), false);
    assert.equal(periodInRange(11, 10), false);
  });

  it("answers a finite value, else #DIV/0! for a division by zero and #NUM! otherwise", () => {
    assert.equal(annuityAnswer(5, 0.1), 5);
    assert.equal(annuityAnswer(Infinity, -1), DIV_ZERO_ERROR);
    assert.equal(annuityAnswer(NaN, 0, true), DIV_ZERO_ERROR);
    assert.equal(annuityAnswer(NaN, 0.1), NUM_ERROR);
    assert.equal(annuityAnswer(-Infinity, 0.1), NUM_ERROR);
  });
});

describe("the annuity functions and NPV through the engine", () => {
  it("never leave a cell empty for an answer with no finite value", () => {
    assert.equal(formulaValue("=NPER(0,0,1000)"), "#DIV/0!");
    assert.equal(formulaValue("=PMT(0.1,0,100)"), "#NUM!");
    assert.equal(formulaValue("=PMT(0,0,100)"), "#NUM!");
    assert.equal(formulaValue("=PV(-1,10,-100)"), "#DIV/0!");
    assert.equal(formulaValue("=NPV(-1,100)"), "#DIV/0!");
    assert.equal(formulaValue("=NPER(0.1,0,1000)"), "#NUM!");
    assert.equal(formulaValue("=NPER(0.2,-10,1000)"), "#NUM!");
  });

  it("answer #NUM! for IPMT and PPMT outside [1, nper + 1)", () => {
    assert.equal(formulaValue("=IPMT(0.1,0,10,1000)"), "#NUM!");
    assert.equal(formulaValue("=IPMT(0.1,11,10,1000)"), "#NUM!");
    assert.equal(formulaValue("=PPMT(0.1,0,10,1000)"), "#NUM!");
    assert.equal(formulaValue("=IPMT(0.1,1,10,1000)"), -100);
  });

  it("read any type but 0 as 1", () => {
    assert.equal(formulaValue("=PMT(0.1,10,1000,0,2)"), formulaValue("=PMT(0.1,10,1000,0,1)"));
    assert.equal(formulaValue("=FV(0.1,10,-100,0,2)"), formulaValue("=FV(0.1,10,-100,0,1)"));
    assert.equal(formulaValue("=PV(0.1,10,-100,0,-3)"), formulaValue("=PV(0.1,10,-100,0,1)"));
  });

  it("read an argument left empty as its default", () => {
    assert.equal(formulaValue("=PMT(0.1,10,100,,1)"), formulaValue("=PMT(0.1,10,100,0,1)"));
    assert.equal(formulaValue("=RATE(10,-100,1000,,,0.05)"), formulaValue("=RATE(10,-100,1000,0,0,0.05)"));
    assert.equal(formulaValue("=PMT(0.1,,100)"), "#NUM!");
  });

  it("answer an argument's error, and #VALUE! for text that is no number", () => {
    assert.equal(formulaValue("=PMT(0.1,10,1/0)"), "#DIV/0!");
    assert.equal(formulaValue('=PMT(0.1,10,"x")'), "#VALUE!");
    assert.equal(formulaValue('=NPV("x",100)'), "#VALUE!");
  });

  it("NPV counts only numbers among the values written directly", () => {
    assert.equal(formulaValue('=NPV(0.1,"x",100)'), formulaValue("=NPV(0.1,100)"));
    assert.equal(formulaValue("=NPV(0.1,TRUE,100)"), formulaValue("=NPV(0.1,100)"));
    assert.equal(formulaValue("=NPV(0.1,NA(),100)"), formulaValue("=NPV(0.1,100)"));
    assert.equal(formulaValue("=NPV(0.1,1/0,100)"), formulaValue("=NPV(0.1,100)"));
  });

  it("answer as before for ordinary arguments", () => {
    assert.equal(formulaValue("=PMT(0.08/12,360,200000)"), -1467.529147758756);
    assert.equal(formulaValue("=NPER(0.01,-100,1000)"), 10.58864445942323);
  });
});

describe("IPMT and PPMT with the payment at the period's start", () => {
  it("carry the first payment into the balance", () => {
    assert.equal(Number(formulaValue("=IPMT(0.1,2,3,1000,0,1)")).toFixed(6), "-63.444109");
    assert.equal(Number(formulaValue("=PPMT(0.1,2,3,1000,0,1)")).toFixed(6), "-302.114804");
    assert.equal(formulaValue("=IPMT(0.1,1,3,1000,0,1)"), 0);
  });
});

const baseSeed = Number(process.env["ANNUITY_SEED"] ?? Date.now() % 1_000_000);

describe(`IPMT and PPMT over generated loans (seed ${baseSeed})`, () => {
  it("split each payment, and the principal parts repay the loan, for either timing", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const rate = 0.001 + random() * 0.2;
      const nper = 1 + Math.floor(random() * 30);
      const pv = 100 + random() * 10000;
      const type = random() < 0.5 ? 0 : 1;
      const pmt = computePmt(rate, nper, pv, 0, type);
      const periods = Array.from({ length: nper }, (_, index) => index + 1);
      const principal = periods.reduce((sum, per) => sum + computePpmt(rate, per, nper, pv, 0, type), 0);
      periods.forEach((per) => assert.ok(Math.abs(computeIpmt(rate, per, nper, pv, 0, type) + computePpmt(rate, per, nper, pv, 0, type) - pmt) < 1e-9));
      assert.ok(Math.abs(principal + pv) < 1e-6 * pv, `seed ${baseSeed}: rate ${rate}, nper ${nper}, type ${type}: principal ${principal}`);
    });
  });
});
