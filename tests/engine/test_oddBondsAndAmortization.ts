// ODDFPRICE, ODDFYIELD, ODDLPRICE, ODDLYIELD, AMORLINC and AMORDEGRC against the worked examples on
// Microsoft's pages, rows Excel recorded (from the ExcelFinancialFunctions library's test data), the
// errors, and generated properties: each yield inverts its price, and AMORLINC's periods add up to
// no more than cost less salvage. Rerun with ODD_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { serialOf, shiftMonths } from "../../src/engine/bondDayCount.ts";
import { dayOf } from "../../src/engine/dayCount.ts";
import { closedDeclining, linearDepreciation, steppedDeclining } from "../../src/engine/frenchDepreciation.ts";
import { oddFirstPrice, oddFirstYield, oddLastPrice, oddLastYield, type OddFirstBond, type OddLastBond } from "../../src/engine/oddCouponMath.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const near = (actual: unknown, expected: number, digits: number, label: string): void => {
  assert.equal(typeof actual, "number", `${label}: ${String(actual)}`);
  assert.ok(Math.abs(Number(actual) - expected) <= 10 ** -digits, `${label}: ${String(actual)} is not ${expected}`);
};

describe("Microsoft's examples", () => {
  it("the odd-period bonds", () => {
    const first = "DATE(2008,11,11),DATE(2021,3,1),DATE(2008,10,15),DATE(2009,3,1)";
    near(formulaValue(`=ODDFPRICE(${first},7.85%,6.25%,100,2,1)`), 113.597717, 6, "ODDFPRICE");
    near(formulaValue(`=ODDFYIELD(${first},5.75%,84.5,100,2,0)`), 0.0772455416, 9, "ODDFYIELD");
    near(formulaValue("=ODDLPRICE(DATE(2008,2,7),DATE(2008,6,15),DATE(2007,10,15),3.75%,4.05%,100,2,0)"), 99.878286, 6, "ODDLPRICE");
    near(formulaValue("=ODDLYIELD(DATE(2008,4,20),DATE(2008,6,15),DATE(2007,12,24),3.75%,99.875,100,2,0)"), 0.045192, 6, "ODDLYIELD");
  });

  it("the French depreciation", () => {
    assert.equal(formulaValue("=AMORDEGRC(2400,DATE(2008,8,19),DATE(2008,12,31),300,1,15%,1)"), 776);
    assert.equal(formulaValue("=AMORLINC(2400,DATE(2008,8,19),DATE(2008,12,31),300,1,15%,1)"), 360);
  });
});

describe("rows Excel recorded", () => {
  it("ODDFPRICE, short and long first periods on each basis", () => {
    near(formulaValue("=ODDFPRICE(DATE(1999,2,28),DATE(2010,6,30),DATE(1998,2,28),DATE(2009,6,30),0.07,0.03,100,2,3)"), 127.711344726, 8, "actual/365");
    near(formulaValue("=ODDFPRICE(DATE(1999,2,28),DATE(2004,3,31),DATE(1977,5,4),DATE(2003,3,31),0.07,0.1,67,2,1)"), 14.12442944739, 8, "actual/actual");
    near(formulaValue("=ODDFPRICE(DATE(1998,2,28),DATE(2004,3,31),DATE(1997,2,28),DATE(2003,3,31),0.07,0.03,100,2,4)"), 118.929776153, 8, "European 30/360");
    near(formulaValue("=ODDFPRICE(DATE(1993,11,30),DATE(2004,3,31),DATE(1992,11,30),DATE(2003,3,31),0.07,0.1,67,2,0)"), 49.15519345839, 8, "US 30/360");
    near(formulaValue("=ODDFPRICE(DATE(2008,6,30),DATE(2010,6,30),DATE(2001,3,31),DATE(2009,6,30),0.07,0.1,67,4,2)"), 61.73953369428, 8, "actual/360");
    near(formulaValue("=ODDFPRICE(DATE(2002,3,31),DATE(2003,5,14),DATE(2000,5,14),DATE(2002,5,14),0.1,0.03,130,4,1)"), 136.648114608, 8, "short");
  });

  it("ODDFYIELD", () => {
    near(formulaValue("=ODDFYIELD(DATE(2009,2,28),DATE(2020,5,30),DATE(2008,9,15),DATE(2009,5,30),0.05,75,89,1,2)"), 0.07763359756356, 9, "actual/360");
    near(
      formulaValue("=ODDFYIELD(DATE(2009,10,31),DATE(2021,12,31),DATE(2009,10,15),DATE(2009,12,31),0.06,100,100,4,1)"),
      0.05999989486267,
      9,
      "a month's last day",
    );
  });

  it("ODDLPRICE and ODDLYIELD, many quasi-coupon periods and a negative yield among them", () => {
    near(formulaValue("=ODDLPRICE(DATE(1999,2,28),DATE(2004,3,31),DATE(1977,5,4),0.1,0.1,67,1,4)"), 4.550564555719, 8, "European 30/360");
    near(formulaValue("=ODDLPRICE(DATE(1993,11,30),DATE(2008,2,29),DATE(1992,11,30),0.1,0.03,67,4,3)"), 143.7475788388, 8, "actual/365");
    near(formulaValue("=ODDLPRICE(DATE(2008,6,30),DATE(2010,6,30),DATE(2001,3,31),0.07,0.1,130,1,0)"), 111.5416666667, 8, "US 30/360");
    near(formulaValue("=ODDLPRICE(DATE(2001,5,14),DATE(2003,5,14),DATE(1997,2,28),0.07,0.03,130,4,1)"), 134.1806762773, 8, "actual/actual");
    near(formulaValue("=ODDLYIELD(DATE(1993,11,30),DATE(1995,11,30),DATE(1992,11,30),0.1,130,100,4,3)"), -0.03579770322038, 9, "negative");
    near(formulaValue("=ODDLYIELD(DATE(2008,6,30),DATE(2010,6,30),DATE(1998,2,28),0.1,67,130,2,1)"), 0.243657265273, 9, "actual/actual");
  });

  it("AMORLINC and AMORDEGRC, a fractional period and a leap day among them", () => {
    near(formulaValue("=AMORLINC(100,DATE(1998,2,28),DATE(2000,2,29),10,0.3,0.07,3)"), 7, 9, "period 0.3");
    near(formulaValue("=AMORLINC(100,DATE(1998,2,28),DATE(2000,2,29),10,1.7,0.07,1)"), 7, 9, "period 1.7");
    assert.equal(formulaValue("=AMORDEGRC(100,DATE(1998,2,28),DATE(2000,2,29),10,0,0.15,4)"), 75);
    assert.equal(formulaValue("=AMORDEGRC(100,DATE(2001,3,31),DATE(2002,5,14),0,1,0.1,1)"), 18);
    assert.equal(formulaValue("=AMORDEGRC(200,DATE(2000,5,14),DATE(2003,3,31),10,1.7,0.15,3)"), 4);
  });
});

describe("errors", () => {
  const first = "DATE(2008,11,11),DATE(2021,3,1),DATE(2008,10,15),DATE(2009,3,1)";
  const last = "DATE(2008,2,7),DATE(2008,6,15),DATE(2007,10,15)";
  const asset = "2400,DATE(2008,8,19),DATE(2008,12,31),300";

  it("ODDFPRICE and ODDFYIELD", () => {
    assert.equal(formulaValue(`=ODDFPRICE("x",DATE(2021,3,1),DATE(2008,10,15),DATE(2009,3,1),7.85%,6.25%,100,2)`), "#VALUE!");
    assert.equal(
      formulaValue("=ODDFPRICE(DATE(2008,10,15),DATE(2021,3,1),DATE(2008,11,11),DATE(2009,3,1),7.85%,6.25%,100,2)"),
      "#NUM!",
      "issue after settlement",
    );
    assert.equal(
      formulaValue("=ODDFPRICE(DATE(2009,3,2),DATE(2021,3,1),DATE(2008,10,15),DATE(2009,3,1),7.85%,6.25%,100,2)"),
      "#NUM!",
      "settlement after first_coupon",
    );
    assert.equal(formulaValue("=ODDFPRICE(DATE(2008,11,11),DATE(2021,3,1),DATE(2008,10,15),DATE(2009,2,1),7.85%,6.25%,100,2)"), "#NUM!", "off the schedule");
    assert.equal(formulaValue(`=ODDFPRICE(${first},-1%,6.25%,100,2)`), "#NUM!");
    assert.equal(formulaValue(`=ODDFPRICE(${first},7.85%,-1%,100,2)`), "#NUM!");
    assert.equal(formulaValue(`=ODDFPRICE(${first},7.85%,6.25%,100,3)`), "#NUM!");
    assert.equal(formulaValue(`=ODDFPRICE(${first},7.85%,6.25%,100,2,5)`), "#NUM!");
    assert.equal(formulaValue(`=ODDFYIELD(${first},5.75%,0,100,2)`), "#NUM!");
    assert.equal(formulaValue(`=ODDFPRICE(${first},7.85%,6.25%,0,2)`), "#NUM!", "redemption 0");
    assert.equal(formulaValue(`=ODDFYIELD(${first},5.75%,84.5,-1,2)`), "#NUM!", "redemption below 0");
  });

  it("ODDLPRICE and ODDLYIELD", () => {
    assert.equal(formulaValue("=ODDLPRICE(DATE(2008,6,15),DATE(2008,6,15),DATE(2007,10,15),3.75%,4.05%,100,2)"), "#NUM!", "settlement at maturity");
    assert.equal(formulaValue("=ODDLPRICE(DATE(2007,10,15),DATE(2008,6,15),DATE(2007,10,15),3.75%,4.05%,100,2)"), "#NUM!", "settlement at last_interest");
    assert.equal(formulaValue(`=ODDLPRICE(${last},3.75%,-1%,100,2)`), "#NUM!");
    assert.equal(formulaValue(`=ODDLYIELD(${last},-1%,99,100,2)`), "#NUM!");
    assert.equal(formulaValue(`=ODDLYIELD(${last},3.75%,0,100,2)`), "#NUM!");
    assert.equal(formulaValue(`=ODDLPRICE(${last},3.75%,4.05%,0,2)`), "#NUM!", "redemption 0");
    assert.equal(formulaValue(`=ODDLYIELD(${last},3.75%,99,-1,2)`), "#NUM!", "redemption below 0");
  });

  it("ODDLYIELD where the basis counts no day left before maturity, so ODDLPRICE is the same at every yield", () => {
    const european = "47786,47787,47693,0.5%";
    assert.equal(formulaValue(`=ODDLPRICE(${european},2%,100,4,4)`), formulaValue(`=ODDLPRICE(${european},9%,100,4,4)`), "30E/360, 30th to 31st");
    assert.equal(formulaValue(`=ODDLYIELD(${european},99,100,4,4)`), "#NUM!");
    const stepped = "19872,19873,19328,7%";
    assert.equal(
      formulaValue(`=ODDLPRICE(${stepped},2%,100,4,0)`),
      formulaValue(`=ODDLPRICE(${stepped},9%,100,4,0)`),
      "US 30/360, stepped dates on settlement",
    );
    assert.equal(formulaValue(`=ODDLYIELD(${stepped},99,100,4,0)`), "#NUM!");
  });

  it("AMORLINC and AMORDEGRC", () => {
    assert.equal(formulaValue(`=AMORLINC(${asset},1,15%,2)`), "#NUM!", "actual/360");
    assert.equal(formulaValue("=AMORLINC(2400,DATE(2008,12,31),DATE(2008,12,31),300,1,15%,1)"), "#NUM!", "purchase at the first period's end");
    assert.equal(formulaValue("=AMORLINC(300,DATE(2008,8,19),DATE(2008,12,31),300,1,15%,1)"), "#NUM!", "salvage at cost");
    assert.equal(formulaValue(`=AMORLINC(${asset},-1,15%,1)`), "#NUM!");
    assert.equal(formulaValue(`=AMORDEGRC(${asset},1,60%,1)`), "#NUM!", "life 1.7");
    assert.equal(typeof formulaValue(`=AMORDEGRC(${asset},1,40%,1)`), "number", "life 2.5, 3 rounded up");
    assert.equal(typeof formulaValue(`=AMORDEGRC(${asset},1,22%,1)`), "number", "life 4.5");
    assert.equal(typeof formulaValue(`=AMORDEGRC(${asset},1,28%,1)`), "number", "life 3.6");
  });

  it("a tiny rate answers at once", () => {
    near(formulaValue("=AMORLINC(1000,DATE(2008,8,19),DATE(2008,12,31),100,1E+14,1E-15,1)"), 1e-12, 20, "the rate on cost");
    assert.equal(typeof formulaValue("=AMORDEGRC(1000,DATE(2008,8,19),DATE(2008,12,31),0,1E+14,1E-15,1)"), "number");
  });

  it("a period past the life is 0", () => {
    assert.equal(formulaValue(`=AMORLINC(${asset},8,15%,1)`), 0);
    assert.equal(formulaValue(`=AMORDEGRC(${asset},8,15%,1)`), 0);
  });
});

const baseSeed = Number(process.env.ODD_SEED ?? Date.now() % 1_000_000);
const FREQUENCIES = [1, 2, 4];
const FIRST_SERIAL = 3000;
const SPAN_DAYS = 50000;
const MOST_PERIODS = 40;
const MOST_DAYS_BEFORE = 900;
const OTHER_YIELD_STEP = 0.05;

const randomDay = (random: Random): number => FIRST_SERIAL + Math.floor(random() * SPAN_DAYS);
const periodsBack = (serial: number, frequency: number, periods: number): number => serialOf(shiftMonths(dayOf(serial), (-12 / frequency) * periods, false));

/** A bond with an odd first period: first_coupon some whole periods before maturity, settlement
 *  before it and issue before settlement. */
function randomOddFirst(random: Random): OddFirstBond {
  const frequency = pick(random, FREQUENCIES);
  const maturity = randomDay(random) + MOST_DAYS_BEFORE * 2;
  const firstCoupon = periodsBack(maturity, frequency, 1 + Math.floor(random() * MOST_PERIODS));
  const settlement = firstCoupon - 1 - Math.floor(random() * MOST_DAYS_BEFORE);
  return { settlement, maturity, issue: settlement - 1 - Math.floor(random() * MOST_DAYS_BEFORE), firstCoupon, frequency, basis: Math.floor(random() * 5) };
}

function randomOddLast(random: Random): OddLastBond {
  const lastInterest = randomDay(random);
  const settlement = lastInterest + 1 + Math.floor(random() * MOST_DAYS_BEFORE);
  const maturity = settlement + 1 + Math.floor(random() * MOST_DAYS_BEFORE);
  return { settlement, maturity, lastInterest, frequency: pick(random, FREQUENCIES), basis: Math.floor(random() * 5) };
}

describe(`generated bonds and assets (seed ${baseSeed})`, () => {
  it("ODDFYIELD answers the yield ODDFPRICE was taken at", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const bond = randomOddFirst(random);
      const [rate, yld] = [random() * 0.15, 0.001 + random() * 0.2];
      const price = oddFirstPrice(bond, rate, yld, 100);
      near(oddFirstYield(bond, rate, price, 100), yld, 8, `seed ${baseSeed}: ${JSON.stringify({ bond, rate, yld })}`);
    });
  });

  it("ODDLYIELD answers the yield ODDLPRICE was taken at, or #NUM! where the price does not depend on it", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: 300 }).forEach(() => {
      const bond = randomOddLast(random);
      const [rate, yld] = [random() * 0.15, random() * 0.2];
      const price = oddLastPrice(bond, rate, yld, 100);
      const label = `seed ${baseSeed}: ${JSON.stringify({ bond, rate, yld })}`;
      if (price === oddLastPrice(bond, rate, yld + OTHER_YIELD_STEP, 100)) assert.equal(oddLastYield(bond, rate, price, 100), NUM_ERROR, label);
      else near(oddLastYield(bond, rate, price, 100), yld, 9, label);
    });
  });

  it("AMORLINC's periods are never below 0 and add up to no more than cost less salvage", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: 300 }).forEach(() => {
      const cost = 100 + Math.floor(random() * 10000);
      const purchased = randomDay(random);
      const base = {
        cost,
        purchased,
        firstPeriodEnd: purchased + 1 + Math.floor(random() * 700),
        salvage: Math.floor(random() * cost),
        rate: 0.02 + random() * 0.5,
      };
      const asset = { ...base, basis: pick(random, [0, 1, 3, 4]) };
      const periods = Array.from({ length: Math.ceil(1 / asset.rate) + 2 }, (_, period) => linearDepreciation({ ...asset, period }));
      const label = `seed ${baseSeed}: ${JSON.stringify(asset)}`;
      assert.ok(
        periods.every((amount) => amount >= 0),
        label,
      );
      assert.ok(periods.reduce((sum, amount) => sum + amount, 0) <= cost - asset.salvage + 1e-9, label);
    });
  });

  it("AMORDEGRC's closed form answers as its steps do", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: 2000 }).forEach(() => {
      const life = 4 + Math.floor(random() * 3000);
      const schedule = { rate: random() * 0.5, life, remaining: 1 + random() * 1e6, salvage: random() < 0.3 ? 0 : random() * 1e5 };
      const steps = 1 + Math.floor(random() * life);
      const [stepped, closed] = [steppedDeclining(schedule, steps), closedDeclining(schedule, steps)];
      const label = `seed ${baseSeed}: ${JSON.stringify({ schedule, steps })}`;
      assert.ok(Math.abs(stepped - closed) <= 1e-12 * Math.max(1, stepped), `${label}: ${stepped} and ${closed}`);
    });
  });
});
