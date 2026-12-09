// PRICEMAT and YIELDMAT answer only when issue < settlement < maturity (#986): Excel records issue after and on
// settlement as #NUM!, and a blank settlement (0) is before any issue. The generated check: over dates in any
// order, the answer is #NUM! exactly when that order fails, else the maturity formula's (#NUM! where it has no value). Rerun with
// MATURITY_DATES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { maturityPrice, maturityYield } from "../../src/engine/bondMath.ts";
import { maturityDatesHold } from "../../src/engine/maturityTerms.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { near } from "./closeness.ts";
import "../../src/engine/functions/index.ts";

const GENERATED = 300;
const FIRST_DAY = 39000;
const DAY_SPAN = 40;
const BASES = 5;
const MATCHING_DIGITS = 9;
const RATE = 0.0625;
const YIELD = 0.061;
const PRICE = 100.0123;

describe("PRICEMAT and YIELDMAT: answers Excel recorded", () => {
  recordedCases("maturity-dates-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("maturityDatesHold", () => {
  it("holds for issue before settlement before maturity", () => {
    assert.equal(maturityDatesHold({ issue: 1, settlement: 2, maturity: 3 }), true);
    assert.equal(maturityDatesHold({ issue: -5, settlement: 0, maturity: 0.5 }), true);
  });
  it("fails for issue on or after settlement", () => {
    assert.equal(maturityDatesHold({ issue: 2, settlement: 2, maturity: 3 }), false);
    assert.equal(maturityDatesHold({ issue: 3, settlement: 2, maturity: 4 }), false);
    assert.equal(maturityDatesHold({ issue: 39397, settlement: 0, maturity: 39551 }), false);
  });
  it("fails for settlement on or after maturity", () => {
    assert.equal(maturityDatesHold({ issue: 1, settlement: 3, maturity: 3 }), false);
    assert.equal(maturityDatesHold({ issue: 1, settlement: 4, maturity: 3 }), false);
  });
  it("fails for any date that is not a number", () => {
    assert.equal(maturityDatesHold({ issue: Number.NaN, settlement: 2, maturity: 3 }), false);
    assert.equal(maturityDatesHold({ issue: 1, settlement: Number.NaN, maturity: 3 }), false);
    assert.equal(maturityDatesHold({ issue: 1, settlement: 2, maturity: Number.NaN }), false);
  });
});

/** The maturity formula's value, or #NUM! where it has none (a 30/360 count of no days between settlement and maturity). */
const expectAnswer = (actual: unknown, formula: number, label: string): void =>
  Number.isFinite(formula) ? near(actual, formula, MATCHING_DIGITS, label) : assert.equal(actual, "#NUM!", label);

const someDay = (random: Random): number => FIRST_DAY + Math.floor(random() * DAY_SPAN);

describe("generated dates in any order", () => {
  const seed = Number(process.env["MATURITY_DATES_SEED"] ?? Date.now());
  const random = seededRandom(seed);
  it(`answer #NUM! exactly when issue < settlement < maturity fails (seed ${seed})`, () => {
    Array.from({ length: GENERATED }, () => [someDay(random), someDay(random), someDay(random), Math.floor(random() * BASES)]).forEach(
      ([settlement = 0, maturity = 0, issue = 0, basis = 0]) => {
        const label = `settlement ${settlement} maturity ${maturity} issue ${issue} basis ${basis} seed ${seed}`;
        const bond = { settlement, maturity, frequency: 1, basis };
        const price = formulaValue(`=PRICEMAT(${settlement},${maturity},${issue},${RATE},${YIELD},${basis})`);
        const yld = formulaValue(`=YIELDMAT(${settlement},${maturity},${issue},${RATE},${PRICE},${basis})`);
        if (!maturityDatesHold({ issue, settlement, maturity })) {
          assert.equal(price, "#NUM!", label);
          assert.equal(yld, "#NUM!", label);
          return;
        }
        expectAnswer(price, maturityPrice(bond, issue, RATE, YIELD), label);
        expectAnswer(yld, maturityYield(bond, issue, RATE, PRICE), label);
      },
    );
  });
});
