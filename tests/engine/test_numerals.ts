// ROMAN, ARABIC, BASE and DECIMAL (#330), against Microsoft's examples. The generated checks: ARABIC
// reads back every number ROMAN writes, in every form; each letter of a generated numeral adds its value
// when no larger letter follows it and subtracts it otherwise; DECIMAL reads back what BASE writes.
// Rerun with NUMERALS_SEED=<seed>. Excel's recorded ARABIC answers: tests/engine/fixtures/arabic-subtractive-excel.json.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { arabicValue, baseText, decimalValue, romanText } from "../../src/engine/functions/numeral-math.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("Microsoft's examples", () => {
  it("ROMAN in every form", () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((form) => formulaValue(`=ROMAN(499,${form})`)),
      ["CDXCIX", "LDVLIV", "XDIX", "VDIV", "ID"],
    );
    assert.equal(formulaValue("=ROMAN(2013,0)"), "MMXIII");
  });

  it("ARABIC, BASE and DECIMAL", () => {
    assert.equal(formulaValue('=ARABIC("LVII")'), 57);
    assert.equal(formulaValue('=ARABIC("mcmxii")'), 1912);
    assert.deepEqual(["=BASE(7,2)", "=BASE(100,16)", "=BASE(15,2,10)"].map(formulaValue), ["111", "64", "0000001111"]);
    assert.deepEqual(['=DECIMAL("FF",16)', "=DECIMAL(111,2)", '=DECIMAL("zap",36)'].map(formulaValue), [255, 7, 45745]);
  });
});

describe("edges", () => {
  it("ROMAN: 0 is empty, TRUE and FALSE are forms 0 and 4, and #VALUE! outside 0 to 3999", () => {
    assert.equal(formulaValue("=ROMAN(0)"), "");
    assert.equal(formulaValue("=ROMAN(499,TRUE)"), "CDXCIX");
    assert.equal(formulaValue("=ROMAN(499,FALSE)"), "ID");
    assert.equal(String(romanText(4000, 0)), "#VALUE!");
    assert.equal(String(romanText(-1, 0)), "#VALUE!");
    assert.equal(String(romanText(1, 5)), "#VALUE!");
    assert.equal(formulaValue('=ROMAN("a")'), "#VALUE!");
  });

  it("ARABIC: a minus, empty text and a blank cell, and #VALUE! for anything else", () => {
    assert.equal(arabicValue("-XIV"), -14);
    assert.equal(arabicValue(""), 0);
    assert.deepEqual(["IIX", "XXC", "IIC", "IIM", "ixix", "VX", "MIIX"].map(arabicValue), [8, 80, 98, 998, 18, 5, 1008]);
    assert.equal(valueBelow([[""]], "=ARABIC(A1)"), 0);
    assert.equal(String(arabicValue("X1")), "#VALUE!");
    assert.equal(String(arabicValue("-")), "#VALUE!");
    assert.equal(formulaValue('=ARABIC(" "&REPT("I",253)&" ")'), 253);
    assert.equal(formulaValue('=ARABIC(" "&REPT("I",254)&" ")'), "#VALUE!");
    assert.equal(formulaValue("=ARABIC(1/0)"), "#DIV/0!");
  });

  it("BASE and DECIMAL: #NUM! outside their ranges or for a digit past the radix", () => {
    assert.equal(String(baseText(-1, 2, 0)), "#NUM!");
    assert.equal(String(baseText(2 ** 53, 2, 0)), "#NUM!");
    assert.equal(String(baseText(7, 1, 0)), "#NUM!");
    assert.equal(String(baseText(7, 37, 0)), "#NUM!");
    assert.equal(String(baseText(7, 2, 256)), "#NUM!");
    assert.equal(String(decimalValue("9", 8)), "#NUM!");
    assert.equal(String(decimalValue("1", 37)), "#NUM!");
  });

  it("answer element by element", () => {
    assert.deepEqual(spilledBeside("=ROMAN({1,4,9})", [[""]]), [["I", "IV", "IX"]]);
  });
});

describe("ARABIC, against Excel's recorded answers", () => {
  recordedCases("arabic-subtractive-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("read back", () => {
  it("ARABIC reads every ROMAN from 0 to 3999 in every form", () => {
    Array.from({ length: 4000 }, (_, number) => number).forEach((number) =>
      [0, 1, 2, 3, 4].forEach((form) => assert.equal(arabicValue(String(romanText(number, form))), number, `${number} form ${form}`)),
    );
  });
});

const baseSeed = Number(process.env.NUMERALS_SEED ?? Date.now() % 1_000_000);

const LETTERS = [..."IVXLCDM"];
const LETTER_VALUES = [1, 5, 10, 50, 100, 500, 1000];
const LONGEST_NUMERAL = 12;

describe(`ARABIC over generated numerals (seed ${baseSeed})`, () => {
  it("adds each letter no larger letter follows, and subtracts each one a larger letter follows", () => {
    const random = seededRandom(baseSeed);
    const letterAt = (): number => Math.floor(random() * LETTERS.length);
    const signedValue = (place: number, index: number, places: number[]): number =>
      (places.slice(index + 1).some((later) => later > place) ? -1 : 1) * (LETTER_VALUES[place] ?? 0);
    Array.from({ length: 2000 }).forEach(() => {
      const places = Array.from({ length: 1 + Math.floor(random() * LONGEST_NUMERAL) }, letterAt);
      const numeral = places.map((place) => LETTERS[place]).join("");
      const expected = places.reduce((sum, place, index) => sum + signedValue(place, index, places), 0);
      assert.equal(arabicValue(numeral), expected, `seed ${baseSeed}: ${numeral}`);
    });
  });
});

describe(`BASE and DECIMAL (seed ${baseSeed})`, () => {
  it("DECIMAL reads back what BASE writes", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const [number, radix] = [Math.floor(random() * 2 ** 40), 2 + Math.floor(random() * 35)];
      assert.equal(decimalValue(String(baseText(number, radix, 0)), radix), number, `seed ${baseSeed}: ${number} in ${radix}`);
    });
  });
});
