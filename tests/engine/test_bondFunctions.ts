// The bond and security functions against the worked examples on Microsoft's pages, the errors
// those pages give, and generated properties: YIELD inverts PRICE when more than one coupon is left,
// on actual/actual the days before and after settlement make up the coupon period, settlement lies
// in [COUPPCD, COUPNCD), and COUPNUM counts the coupons stepped from COUPNCD to maturity.
// Rerun with BOND_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { couponDays, couponPeriod, daysBeforeSettlement, daysToNextCoupon, serialOf, shiftMonths } from "../../src/engine/bondDayCount.ts";
import { bondPrice, bondYield, type Bond } from "../../src/engine/bondMath.ts";
import { dayOf, isLastOfMonth } from "../../src/engine/dayCount.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const near = (actual: unknown, expected: number, digits: number, label: string): void => {
  assert.equal(typeof actual, "number", `${label}: ${String(actual)}`);
  assert.ok(Math.abs(Number(actual) - expected) <= 10 ** -digits, `${label}: ${String(actual)} is not ${expected}`);
};

describe("Microsoft's examples", () => {
  it("the coupon dates", () => {
    const terms = "DATE(2011,1,25),DATE(2011,11,15),2,1";
    assert.equal(formulaValue(`=COUPDAYBS(${terms})`), 71);
    assert.equal(formulaValue(`=COUPDAYS(${terms})`), 181);
    assert.equal(formulaValue(`=COUPDAYSNC(${terms})`), 110);
    assert.equal(formulaValue(`=COUPNCD(${terms})`), 40678);
    assert.equal(formulaValue(`=COUPPCD(${terms})`), 40497);
    assert.equal(formulaValue("=COUPNUM(DATE(2007,1,25),DATE(2008,11,15),2,1)"), 4);
  });

  it("the coupon bonds", () => {
    near(formulaValue("=PRICE(DATE(2008,2,15),DATE(2017,11,15),5.75%,6.5%,100,2,0)"), 94.63436162, 8, "PRICE");
    near(formulaValue("=YIELD(DATE(2008,2,15),DATE(2016,11,15),5.75%,95.04287,100,2,0)"), 0.065, 7, "YIELD");
    near(formulaValue("=DURATION(DATE(2018,7,1),DATE(2048,1,1),8%,9%,2,1)"), 10.9191453, 7, "DURATION");
    near(formulaValue("=MDURATION(DATE(2008,1,1),DATE(2016,1,1),8%,9%,2,1)"), 5.735669813, 9, "MDURATION");
  });

  it("the securities paying at maturity or at a discount", () => {
    // DISC's page lists 0.001038 beside dates 2018-07-01 to 2048-01-01; that answer is for the
    // page's earlier dates, 2008-07-01 to 2028-01-01 (19.5 years), which is what this checks.
    near(formulaValue("=DISC(DATE(2008,7,1),DATE(2028,1,1),97.975,100,1)"), 0.001038, 6, "DISC");
    near(formulaValue("=INTRATE(DATE(2008,2,15),DATE(2008,5,15),1000000,1014420,2)"), 0.05768, 10, "INTRATE");
    near(formulaValue("=RECEIVED(DATE(2008,2,15),DATE(2008,5,15),1000000,5.75%,2)"), 1014584.654, 3, "RECEIVED");
    near(formulaValue("=PRICEDISC(DATE(2008,2,16),DATE(2008,3,1),5.25%,100,2)"), 99.79583333, 8, "PRICEDISC");
    near(formulaValue("=YIELDDISC(DATE(2008,2,16),DATE(2008,3,1),99.795,100,2)"), 0.052823, 6, "YIELDDISC");
    near(formulaValue("=PRICEMAT(DATE(2008,2,15),DATE(2008,4,13),DATE(2007,11,11),6.1%,6.1%,0)"), 99.98449888, 8, "PRICEMAT");
    near(formulaValue("=YIELDMAT(DATE(2008,3,15),DATE(2008,11,3),DATE(2007,11,8),6.25%,100.0123,0)"), 0.060954334, 9, "YIELDMAT");
    near(formulaValue("=ACCRINTM(DATE(2008,4,1),DATE(2008,6,15),10%,1000,3)"), 20.54794521, 8, "ACCRINTM");
  });

  it("ACCRINT", () => {
    near(formulaValue("=ACCRINT(DATE(2008,3,1),DATE(2008,8,31),DATE(2008,5,1),10%,1000,2,0)"), 16.66666667, 8, "from issue");
    near(formulaValue("=ACCRINT(DATE(2008,3,5),DATE(2008,8,31),DATE(2008,5,1),10%,1000,2,0,FALSE)"), 15.55555556, 8, "issue on the 5th");
    near(formulaValue("=ACCRINT(DATE(2008,4,5),DATE(2008,8,31),DATE(2008,5,1),10%,1000,2,0,TRUE)"), 7.222222222, 9, "issue in April");
  });

  it("the Treasury bills", () => {
    near(formulaValue("=TBILLEQ(DATE(2008,3,31),DATE(2008,6,1),9.14%)"), 0.094151494, 9, "TBILLEQ");
    near(formulaValue("=TBILLPRICE(DATE(2008,3,31),DATE(2008,6,1),9%)"), 98.45, 10, "TBILLPRICE");
    near(formulaValue("=TBILLYIELD(DATE(2008,3,31),DATE(2008,6,1),98.45)"), 0.091417, 6, "TBILLYIELD");
  });
});

// Answers Excel gave, recorded in the ExcelFinancialFunctions test data (fsprojects, Apache-2.0,
// tests/ExcelFinancialFunctions.Tests/testdata), to the 1e-6 that suite compares to.
describe("answers Excel recorded", () => {
  const cases: readonly (readonly [string, number])[] = [
    ["=TBILLEQ(DATE(1980,2,15),DATE(1980,8,23),0.01)", 0.01019063395621],
    ["=TBILLEQ(DATE(1980,2,15),DATE(1980,8,23),0.25)", 0.2903362798279],
    ["=PRICE(DATE(2003,2,14),DATE(2008,2,29),0.1,0.03,100,1,3)", 132.2805432762],
    ["=PRICE(DATE(1984,3,4),DATE(1990,3,4),0.07,0.1,110,4,1)", 92.11501416742],
    ["=YIELD(DATE(1981,3,31),DATE(2003,5,14),0.1,499.741321962536,100,1,4)", -0.0280030397807502],
    ["=ACCRINT(DATE(1993,2,28),DATE(2010,7,5),DATE(2000,7,2),0.07,10000,1,3)", 5133.97260274],
    ["=ACCRINT(DATE(2018,8,15),DATE(2019,2,15),DATE(2019,2,15),0.02125,100,2,1)", 1.0625],
    ["=COUPDAYSNC(DATE(2003,2,14),DATE(2008,2,29),2,4)", 14],
    ["=COUPDAYSNC(DATE(1984,3,4),DATE(1990,4,5),4,0)", 31],
    ["=DURATION(DATE(2003,2,14),DATE(2008,2,29),23,0.1,1,3)", 2.277471215048],
    ["=DURATION(DATE(2008,2,13),DATE(2011,5,13),100,0.07,4,0)", 1.693637802318],
  ];

  it("to within 1e-6", () => cases.forEach(([formula, excel]) => near(formulaValue(formula), excel, 6, formula)));
});

describe("the errors Microsoft's pages give", () => {
  it("settlement on or after maturity, a frequency other than 1, 2 or 4, a basis outside 0 to 4", () => {
    assert.equal(String(formulaValue("=COUPNUM(DATE(2011,11,15),DATE(2011,11,15),2)")), "#NUM!");
    assert.equal(String(formulaValue("=COUPDAYS(DATE(2011,1,25),DATE(2011,11,15),3)")), "#NUM!");
    assert.equal(String(formulaValue("=COUPDAYS(DATE(2011,1,25),DATE(2011,11,15),2,5)")), "#NUM!");
    assert.equal(String(formulaValue("=PRICE(DATE(2008,2,15),DATE(2017,11,15),5.75%,6.5%,100,2,-1)")), "#NUM!");
  });

  it("a date that is no date", () => {
    assert.equal(String(formulaValue('=COUPDAYS("not a date",DATE(2011,11,15),2)')), "#VALUE!");
    assert.equal(String(formulaValue("=DISC(-1,DATE(2011,11,15),97,100)")), "#VALUE!");
  });

  it("each function's own range", () => {
    assert.equal(String(formulaValue("=PRICE(DATE(2008,2,15),DATE(2017,11,15),-1%,6.5%,100,2)")), "#NUM!");
    assert.equal(String(formulaValue("=YIELD(DATE(2008,2,15),DATE(2016,11,15),5.75%,0,100,2)")), "#NUM!");
    assert.equal(String(formulaValue("=DISC(DATE(2008,7,1),DATE(2028,1,1),0,100)")), "#NUM!");
    assert.equal(String(formulaValue("=TBILLPRICE(DATE(2008,3,31),DATE(2009,4,1),9%)")), "#NUM!");
    assert.equal(String(formulaValue("=ACCRINTM(DATE(2008,6,15),DATE(2008,4,1),10%,1000)")), "#NUM!");
    assert.equal(String(formulaValue("=ACCRINT(DATE(2008,3,1),DATE(2008,8,31),DATE(2008,5,1),0,1000,2)")), "#NUM!");
  });

  it("ACCRINT's par is 1000 when written empty", () => {
    const withPar = formulaValue("=ACCRINT(DATE(2008,3,1),DATE(2008,8,31),DATE(2008,5,1),10%,1000,2,0)");
    assert.equal(formulaValue("=ACCRINT(DATE(2008,3,1),DATE(2008,8,31),DATE(2008,5,1),10%,,2,0)"), withPar);
  });
});

const baseSeed = Number(process.env.BOND_SEED ?? Date.now() % 1_000_000);
const FREQUENCIES = [1, 2, 4];
const FIRST_SERIAL = 3000;
const SPAN_DAYS = 60000;
const LONGEST_DAYS = 11000;

function randomBond(random: Random, basis: number): Bond {
  const settlement = FIRST_SERIAL + Math.floor(random() * SPAN_DAYS);
  return { settlement, maturity: settlement + 1 + Math.floor(random() * LONGEST_DAYS), frequency: pick(random, FREQUENCIES), basis };
}

describe(`generated bonds (seed ${baseSeed})`, () => {
  it("YIELD answers the yield PRICE was taken at, with more than one coupon left", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const bond = randomBond(random, Math.floor(random() * 5));
      if (couponPeriod(bond.settlement, bond.maturity, bond.frequency).count <= 1) return;
      const [rate, yld] = [random() * 0.15, 0.001 + random() * 0.2];
      const price = bondPrice(bond, rate, yld, 100);
      near(bondYield(bond, rate, price, 100), yld, 9, `seed ${baseSeed}: ${JSON.stringify({ bond, rate, yld })}`);
    });
  });

  it("settlement lies in its coupon period, and actual/actual splits the period's days there", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: 2000 }).forEach(() => {
      const bond = randomBond(random, 1);
      const period = couponPeriod(bond.settlement, bond.maturity, bond.frequency);
      const label = `seed ${baseSeed}: ${JSON.stringify(bond)}`;
      assert.ok(period.previous <= bond.settlement && bond.settlement < period.next, label);
      assert.equal(
        daysBeforeSettlement(period, bond.settlement, 1) + daysToNextCoupon(period, bond.settlement, 1),
        couponDays(period, bond.frequency, 1),
        label,
      );
    });
  });

  it("COUPNUM counts the coupons stepped from COUPNCD to maturity", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: 500 }).forEach(() => {
      const bond = randomBond(random, 0);
      const period = couponPeriod(bond.settlement, bond.maturity, bond.frequency);
      const end = dayOf(bond.maturity);
      const stepBack = (date: ReturnType<typeof dayOf>) => shiftMonths(date, -12 / bond.frequency, isLastOfMonth(end));
      const coupons = Array.from({ length: period.count - 1 }).reduce<ReturnType<typeof dayOf>>((date) => stepBack(date), end);
      const label = `seed ${baseSeed}: ${JSON.stringify(bond)}`;
      assert.equal(serialOf(coupons), period.next, label);
      assert.equal(serialOf(stepBack(coupons)), period.previous, label);
    });
  });
});
