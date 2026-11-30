// CUMIPMT, CUMPRINC, MIRR, XNPV and XIRR against the worked examples on Microsoft's pages. The
// generated check: XNPV at XIRR's rate is 0, and CUMIPMT + CUMPRINC over a whole loan pays the
// payments. Rerun a failure with CASHFLOW_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cumulativeInterest, cumulativePrincipal, datedIrr, datedNpv, modifiedIrr } from "../../src/engine/cashFlowMath.ts";
import { computePmt } from "../../src/engine/financial-math.ts";
import { dateToSerial } from "../../src/engine/date-utils.ts";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { seededRandom } from "./seededRandom.ts";

const serialOf = (year: number, month: number, day: number): number => dateToSerial(new Date(Date.UTC(year, month - 1, day)));
const fixed = (value: unknown, digits: number): string => (typeof value === "number" ? value.toFixed(digits) : String(value));
const loan = { rate: 0.09 / 12, nper: 360, pv: 125000, startPeriod: 13, endPeriod: 24, type: 0 };

describe("cumulativeInterest and cumulativePrincipal", () => {
  it("answer Microsoft's examples", () => {
    assert.equal(fixed(cumulativeInterest(loan), 2), "-11135.23");
    assert.equal(fixed(cumulativeInterest({ ...loan, startPeriod: 1, endPeriod: 1 }), 2), "-937.50");
    assert.equal(fixed(cumulativePrincipal(loan), 7), "-934.1071234");
    assert.equal(fixed(cumulativePrincipal({ ...loan, startPeriod: 1, endPeriod: 1 }), 8), "-68.27827118");
  });

  it("truncate nper, the periods and type", () => {
    assert.equal(cumulativePrincipal({ ...loan, nper: 360.9, startPeriod: 1, endPeriod: 1 }), cumulativePrincipal({ ...loan, startPeriod: 1, endPeriod: 1 }));
    assert.equal(cumulativeInterest({ ...loan, type: 0.5 }), cumulativeInterest(loan));
    assert.equal(cumulativeInterest({ ...loan, startPeriod: 13.7, endPeriod: 24.2 }), cumulativeInterest(loan));
  });

  it("are #NUM! for a rate, nper or pv at or below 0, periods out of order or range, or a type but 0 and 1", () => {
    [{ rate: 0 }, { nper: 0 }, { pv: -1 }, { startPeriod: 0 }, { startPeriod: 25 }, { endPeriod: 361 }, { type: 2 }].forEach((change) =>
      assert.equal(cumulativeInterest({ ...loan, ...change }), NUM_ERROR, JSON.stringify(change)),
    );
  });
});

describe("modifiedIrr", () => {
  const values = [-120000, 39000, 30000, 21000, 37000, 46000];

  it("answers Microsoft's examples", () => {
    assert.equal(fixed(modifiedIrr(values, 0.1, 0.12), 6), "0.126094");
    assert.equal(fixed(modifiedIrr(values.slice(0, 4), 0.1, 0.12), 6), "-0.048045");
    assert.equal(fixed(modifiedIrr(values, 0.1, 0.14), 6), "0.134759");
  });

  it("is #DIV/0! without both an inflow and an outflow", () => {
    assert.equal(modifiedIrr([1, 2, 3], 0.1, 0.1), DIV_ZERO_ERROR);
    assert.equal(modifiedIrr([-1, -2], 0.1, 0.1), DIV_ZERO_ERROR);
    assert.equal(modifiedIrr([-100, 110], -1, 0), DIV_ZERO_ERROR);
    assert.equal(modifiedIrr([-100, 110], 0, -1), DIV_ZERO_ERROR);
  });
});

describe("datedNpv and datedIrr", () => {
  const values = [-10000, 2750, 4250, 3250, 2750];
  const dates = [serialOf(2008, 1, 1), serialOf(2008, 3, 1), serialOf(2008, 10, 30), serialOf(2009, 2, 15), serialOf(2009, 4, 1)];

  it("answer Microsoft's examples", () => {
    assert.equal(fixed(datedNpv(0.09, values, dates), 2), "2086.65");
    assert.equal(fixed(datedIrr(values, dates), 9), "0.373362534");
  });

  it("are #NUM! when the counts differ or a date comes before the first", () => {
    assert.equal(datedNpv(0.09, values, dates.slice(0, 4)), NUM_ERROR);
    assert.equal(datedNpv(0.09, [1, 2], [serialOf(2008, 1, 2), serialOf(2008, 1, 1)]), NUM_ERROR);
    assert.equal(datedIrr(values, dates.slice(0, 4)), NUM_ERROR);
  });

  it("are #VALUE! for a date that is none of Excel's", () => {
    assert.equal(datedNpv(0.1, [-100, 110], [-1, 1]), VALUE_ERROR);
    assert.equal(datedIrr([-100, 110], [-1, 1]), VALUE_ERROR);
    assert.equal(datedNpv(0.1, [-100, 110], [1, 2958466]), VALUE_ERROR);
  });

  it("XIRR is #NUM! without both a positive and a negative value", () => {
    assert.equal(datedIrr([1, 2], [serialOf(2008, 1, 1), serialOf(2009, 1, 1)]), NUM_ERROR);
  });
});

describe("through the engine", () => {
  it("read ranges, a text date, and answer #VALUE! for a non-number among dated values", () => {
    const data = [
      [{ v: -10000 }, { v: "2008-01-01" }, { v: "=XNPV(0.09,A1:A5,B1:B5)" }],
      [{ v: 2750 }, { v: "2008-03-01" }, { v: "=XIRR(A1:A5,B1:B5)" }],
      [{ v: 4250 }, { v: "2008-10-30" }, { v: '=XNPV(0.09,{-100,50},{"x",1})' }],
      [{ v: 3250 }, { v: "2009-02-15" }, { v: "=CUMIPMT(0.09/12,360,125000,13,24,0)" }],
      [{ v: 2750 }, { v: "2009-04-01" }, { v: "" }],
    ];
    const column = new SpreadsheetEngine().calculate({ name: "S", data }).data.map((row) => row[2]);
    assert.deepEqual(
      column.slice(0, 4).map((value, index) => (index === 2 ? value : fixed(value, 2))),
      ["2086.65", "0.37", "#VALUE!", "-11135.23"],
    );
  });
});

const baseSeed = Number(process.env.CASHFLOW_SEED ?? Date.now() % 1_000_000);

describe(`cash flows over generated data (seed ${baseSeed})`, () => {
  it("XNPV at XIRR's rate is 0, and the cumulative parts of a whole loan pay its payments", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 100 }).forEach(() => {
      const count = 2 + Math.floor(random() * 6);
      const values = [-(1000 + random() * 9000), ...Array.from({ length: count - 1 }, () => 100 + random() * 4000)];
      const dates = values.map((_, index) => serialOf(2010, 1, 1) + index * (30 + Math.floor(random() * 200)));
      const rate = datedIrr(values, dates);
      if (typeof rate === "number") assert.ok(Math.abs(Number(datedNpv(rate, values, dates))) < 1e-4, `seed ${baseSeed}: ${values} ${dates}`);
      const nper = 1 + Math.floor(random() * 60);
      const whole = { rate: 0.001 + random() * 0.05, nper, pv: 1000 + random() * 100000, startPeriod: 1, endPeriod: nper, type: random() < 0.5 ? 0 : 1 };
      const paid = Number(cumulativeInterest(whole)) + Number(cumulativePrincipal(whole));
      assert.ok(Math.abs(paid - nper * computePmt(whole.rate, nper, whole.pv, 0, whole.type)) < 1e-6 * whole.pv, `seed ${baseSeed}: ${JSON.stringify(whole)}`);
    });
  });
});
