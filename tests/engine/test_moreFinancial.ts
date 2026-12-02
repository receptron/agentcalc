// VDB, FVSCHEDULE, PDURATION, RRI, ISPMT, DOLLARDE and DOLLARFR against the worked examples on
// Microsoft's pages, the errors those pages give, and generated properties that tie each rule to
// another: VDB adds up over its periods (with the switch, only at whole periods, as in Excel), RRI
// and PDURATION undo each other, and so do DOLLARFR and DOLLARDE. Rerun with MORE_FINANCIAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { variableDecliningBalance, type VdbArguments } from "../../src/engine/variableDepreciation.ts";
import { decimalDollar, equivalentRate, fractionalDollar, periodsToGrow } from "../../src/engine/moreFinancialMath.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const cents = (value: unknown): string => (typeof value === "number" ? value.toFixed(2) : String(value));
const vdb = (overrides: Partial<VdbArguments>): ReturnType<typeof variableDecliningBalance> =>
  variableDecliningBalance({ cost: 2400, salvage: 300, life: 10, start: 0, end: 1, factor: 2, noSwitch: false, ...overrides });

describe("VDB", () => {
  it("answers Microsoft's examples", () => {
    const answers = [
      "=VDB(2400,300,10*365,0,1)",
      "=VDB(2400,300,10*12,0,1)",
      "=VDB(2400,300,10,0,1)",
      "=VDB(2400,300,10*12,6,18)",
      "=VDB(2400,300,10*12,6,18,1.5)",
      "=VDB(2400,300,10,0,0.875,1.5)",
    ].map((formula) => cents(formulaValue(formula)));
    assert.deepEqual(answers, ["1.32", "40.00", "480.00", "396.31", "311.81", "315.00"]);
  });

  it("switches to straight line when that is larger, unless no_switch is TRUE", () => {
    // At factor 1 over 5 periods the straight line (800 − 0) / 4 = 200 beats 0.2 × 800 = 160 in period 2.
    assert.equal(cents(vdb({ cost: 1000, salvage: 0, life: 5, start: 1, end: 2, factor: 1 })), "200.00");
    assert.equal(cents(vdb({ cost: 1000, salvage: 0, life: 5, start: 1, end: 2, factor: 1, noSwitch: true })), "160.00");
    assert.equal(cents(formulaValue("=VDB(1000,0,5,1,2,1,TRUE)")), "160.00");
    assert.equal(cents(formulaValue("=VDB(1000,0,5,1,2,1,FALSE)")), "200.00");
  });

  it("with the switch, does not add up over a fractional split, as Excel does not", () => {
    // Excel's value, recorded by ExcelFinancialFunctions' compatibility page; LibreOffice (since 5.3) gives 0.
    const split = "VDB(100,10,13,0,1,1,SWITCH)-VDB(100,10,13,0,0.5,1,SWITCH)-VDB(100,10,13,0.5,1,1,SWITCH)";
    assert.equal(formulaValue(`=ROUND(${split.replaceAll("SWITCH", "FALSE")},4)`), 0.1479);
    assert.equal(formulaValue(`=ROUND(${split.replaceAll("SWITCH", "TRUE")},4)`), 0);
  });

  it("moves a fractional start past half the life back to the half, as Gnumeric's get_vdb does (not checked in Excel)", () => {
    assert.equal(cents(vdb({ start: 6.5, end: 8 })), "220.20");
    assert.equal(cents(vdb({ start: 4.5, end: 8 })), "477.05");
  });

  it("answers #NUM! for what it refuses", () => {
    const refused: Partial<VdbArguments>[] = [
      { cost: -1 },
      { cost: 0, salvage: 0 },
      { salvage: -1 },
      { salvage: 2500 },
      { life: 0 },
      { start: -1 },
      { start: 2, end: 1 },
      { end: 11 },
      { factor: 0 },
    ];
    refused.forEach((overrides) => assert.equal(vdb(overrides), NUM_ERROR, JSON.stringify(overrides)));
  });

  it("reads its arguments: a left-out factor is 2, an error is the answer, text is #VALUE!", () => {
    assert.equal(formulaValue("=VDB(2400,300,10,0,1,2)"), formulaValue("=VDB(2400,300,10,0,1)"));
    assert.equal(formulaValue("=VDB(2400,300,10,0,1/0)"), "#DIV/0!");
    assert.equal(formulaValue('=VDB("x",300,10,0,1)'), "#VALUE!");
    assert.equal(formulaValue("=VDB(2400,300,10,0,1,2,NA())"), "#N/A");
  });
});

describe("FVSCHEDULE", () => {
  it("answers Microsoft's example and reads a range with a blank cell as no interest", () => {
    assert.equal(cents(formulaValue("=FVSCHEDULE(1,{0.09,0.11,0.1})")), "1.33");
    assert.equal(valueBelow([[0.1], [""], [0.2]], "=FVSCHEDULE(1,A1:A3)"), 1.1 * 1.2);
    assert.equal(formulaValue("=FVSCHEDULE(100,0.05)"), 105);
  });

  it("answers #VALUE! for anything in the schedule that is no number, and an error itself", () => {
    assert.equal(formulaValue('=FVSCHEDULE(1,{0.1,"a"})'), "#VALUE!");
    assert.equal(formulaValue("=FVSCHEDULE(1,{0.1,TRUE})"), "#VALUE!");
    assert.equal(formulaValue('=FVSCHEDULE(1,{"",0.1})'), "#VALUE!");
    assert.equal(formulaValue('=FVSCHEDULE(1,"")'), "#VALUE!");
    assert.equal(valueBelow([[0.1], [""]], "=FVSCHEDULE(1,A2)"), 1);
    assert.equal(valueBelow([[0.1], ["=NA()"]], "=FVSCHEDULE(1,A1:A2)"), "#N/A");
  });
});

describe("PDURATION, RRI and ISPMT", () => {
  it("answer Microsoft's examples", () => {
    assert.equal(formulaValue("=ROUND(PDURATION(2.5%,2000,2200),2)"), 3.86);
    assert.equal(formulaValue("=ROUND(PDURATION(0.025/12,1000,1200),1)"), 87.6);
    assert.equal(formulaValue("=ROUND(RRI(96,10000,11000),7)"), 0.0009933);
    assert.equal(formulaValue("=ROUND(ISPMT(0.1/12,1,3*12,8000000),2)"), -64814.81);
    assert.equal(formulaValue("=ROUND(ISPMT(0.1,1,3,8000000),2)"), -533333.33);
  });

  it("answer the errors their pages give", () => {
    ["=PDURATION(0,1,2)", "=PDURATION(0.1,0,2)", "=PDURATION(0.1,1,-2)", "=RRI(0,1,2)", "=RRI(1,0,2)", "=RRI(2,1,-1)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
    assert.equal(formulaValue("=ISPMT(0.1,1,0,100)"), "#DIV/0!");
  });
});

describe("DOLLARDE and DOLLARFR", () => {
  it("answer Microsoft's examples", () => {
    assert.equal(formulaValue("=DOLLARDE(1.02,16)"), 1.125);
    assert.equal(formulaValue("=ROUND(DOLLARDE(1.1,32),10)"), 1.3125);
    assert.equal(formulaValue("=DOLLARFR(1.125,16)"), 1.02);
    assert.equal(formulaValue("=DOLLARFR(1.125,32)"), 1.04);
  });

  it("truncate the fraction; below 0 is #NUM!, from 0 up to 1 #DIV/0!; 10 and 100 scale exactly", () => {
    assert.equal(decimalDollar(1.02, 16.9), 1.125);
    assert.equal(decimalDollar(1.02, -1), NUM_ERROR);
    assert.equal(formulaValue("=DOLLARDE(1.02,0.5)"), "#DIV/0!");
    assert.equal(decimalDollar(1.5, 10), 1.5);
    assert.equal(fractionalDollar(1.25, 100), 1.25);
    assert.equal(decimalDollar(-1.02, 16), -1.125);
  });
});

const baseSeed = Number(process.env.MORE_FINANCIAL_SEED ?? Date.now() % 1_000_000);
const between = (random: Random, low: number, high: number): number => low + random() * (high - low);
const close = (actual: unknown, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));
const RUNS = 200;
const TOLERANCE = 1e-9;
const MAX_LIFE = 30;

describe(`generated properties (seed ${baseSeed})`, () => {
  it("VDB adds up over consecutive spans (with the switch, at whole periods), and over its whole life is cost − salvage", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: RUNS }).forEach(() => {
      const cost = between(random, 1, 1e6);
      const life = 1 + Math.floor(random() * MAX_LIFE);
      const args = { cost, salvage: random() * cost, life, factor: between(random, 0.1, 4), noSwitch: random() < 0.5 };
      const bound = (): number => (args.noSwitch ? random() * life : Math.floor(random() * (life + 1)));
      const [a, b] = [bound(), bound()].sort((x, y) => x - y);
      const whole = vdb({ ...args, start: 0, end: life });
      const message = `seed ${baseSeed}: ${JSON.stringify({ ...args, a, b })}`;
      assert.ok(
        close(Number(vdb({ ...args, start: 0, end: a })) + Number(vdb({ ...args, start: a, end: b })), Number(vdb({ ...args, start: 0, end: b })), TOLERANCE),
        message,
      );
      if (!args.noSwitch) assert.ok(close(whole, args.cost - args.salvage, TOLERANCE), message);
    });
  });

  it("PDURATION undoes RRI", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: RUNS }).forEach(() => {
      const [nper, pv] = [between(random, 0.5, 500), between(random, 1, 1e6)];
      const fv = pv * between(random, 1.001, 10);
      const rate = Number(equivalentRate(nper, pv, fv));
      assert.ok(close(periodsToGrow(rate, pv, fv), nper, TOLERANCE), `seed ${baseSeed}: ${JSON.stringify({ nper, pv, fv })}`);
    });
  });

  it("DOLLARDE undoes DOLLARFR", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: RUNS }).forEach(() => {
      const price = between(random, -1e4, 1e4);
      const fraction = 1 + Math.floor(random() * 1000);
      const back = decimalDollar(Number(fractionalDollar(price, fraction)), fraction);
      assert.ok(close(back, price, TOLERANCE), `seed ${baseSeed}: ${JSON.stringify({ price, fraction, back })}`);
    });
  });
});
