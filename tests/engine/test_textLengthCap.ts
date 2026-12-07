// Excel's 32767-unit cap on text: the rule in textLengthCap.ts, Excel's recorded answers
// (tests/engine/fixtures/text-length-cap-excel.json), and generated formulas around the cap checked
// against the answer the rule gives them (textCapGenerator.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CALC_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { MAX_TEXT_LENGTH, cutToTextCap, withinTextCap, type TextProducer } from "../../src/engine/textLengthCap.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom } from "./seededRandom.ts";
import { CAP_UNITS, capCase } from "./textCapGenerator.ts";

const SEED = 20261207;
const GENERATED_CASES = 300;
const ASTRAL = "😀";
const atCap = "a".repeat(MAX_TEXT_LENGTH);
const REFUSING_WITH_VALUE: TextProducer[] = ["SUBSTITUTE", "REPLACE", "REPT"];
const REFUSING_WITH_CALC: TextProducer[] = ["CONCAT", "TEXTJOIN"];
const CUTTING: TextProducer[] = ["CONCATENATE", "&"];
const PRODUCERS = [...REFUSING_WITH_VALUE, ...REFUSING_WITH_CALC, ...CUTTING];
const brief = (text: string): string => (text.length > CAP_UNITS / 2 ? `text of ${text.length} units` : text);

describe("cutToTextCap", () => {
  it("keeps text within the cap", () => {
    ["", "a", ASTRAL, atCap, `${"a".repeat(MAX_TEXT_LENGTH - 2)}${ASTRAL}`].forEach((text) => assert.equal(cutToTextCap(text), text));
  });

  it("keeps the first 32767 units of longer text", () => {
    assert.equal(cutToTextCap(`${atCap}b`), atCap);
    assert.equal(cutToTextCap(atCap + atCap), atCap);
  });

  it("drops an astral character the cut would split, as Excel does", () => {
    assert.equal(cutToTextCap(`${"a".repeat(MAX_TEXT_LENGTH - 1)}${ASTRAL}`), "a".repeat(MAX_TEXT_LENGTH - 1));
    assert.equal(cutToTextCap(ASTRAL.repeat(MAX_TEXT_LENGTH)).length, MAX_TEXT_LENGTH - 1);
  });
});

describe("withinTextCap", () => {
  it("leaves every producer's answer within the cap alone", () => {
    PRODUCERS.forEach((producer) => ["", "abc", atCap].forEach((text) => assert.equal(withinTextCap(producer, text), text, producer)));
  });

  it("refuses an over-long answer with #VALUE! from SUBSTITUTE, REPLACE and REPT, with #CALC! from CONCAT and TEXTJOIN", () => {
    REFUSING_WITH_VALUE.forEach((producer) => assert.equal(withinTextCap(producer, `${atCap}b`), VALUE_ERROR, producer));
    REFUSING_WITH_CALC.forEach((producer) => assert.equal(withinTextCap(producer, `${atCap}b`), CALC_ERROR, producer));
  });

  it("cuts an over-long answer from & and CONCATENATE", () => {
    CUTTING.forEach((producer) => assert.equal(withinTextCap(producer, `${atCap}b`), atCap, producer));
  });
});

describe("The text cap in formulas", () => {
  it("cuts each & as it joins, left to right", () => {
    assert.equal(formulaValue(`=LEN(REPT("a",32766)&"${ASTRAL}"&"b")`), MAX_TEXT_LENGTH);
    assert.equal(formulaValue(`=RIGHT(REPT("a",32766)&"${ASTRAL}"&"b",1)`), "b");
  });

  it("leaves ordinary joins alone", () => {
    assert.equal(formulaValue('="a"&1+2'), "a3");
    assert.equal(formulaValue("=0.1+0.2&TRUE"), "0.3TRUE");
    assert.equal(formulaValue('=CONCATENATE("a",1,"b")'), "a1b");
  });
});

describe("The text cap, against Excel's recorded answers", () => {
  recordedCases("text-length-cap-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe(`Generated formulas around the text cap (seed ${SEED})`, () => {
  it("answer within the cap as written, and past it cut or refused as each function does", () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES }, () => capCase(random)).forEach(({ formula, expected }) => {
      const actual = String(formulaValue(formula));
      assert.ok(actual === expected, `${formula}: ${brief(actual)}, expected ${brief(expected)}`);
    });
  });
});
