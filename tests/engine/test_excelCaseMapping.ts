// UPPER, LOWER and PROPER map one UTF-16 unit to one (excelCaseMapping.ts): checked over every BMP unit
// and astral samples, by rule, and against Excel's recorded answers (fixtures/case-mapping-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { excelLower, excelProper, excelUpper } from "../../src/engine/excelCaseMapping.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const LAST_BMP = 0xffff;
const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;
const ASTRAL_SAMPLES = ["𐐨", "𐐀", "𞤢", "𞤀", "😀", "𠀀", "𝐀", "🅐"];

const bmpUnits = (): string[] =>
  Array.from({ length: LAST_BMP + 1 }, (_, code) => code)
    .filter((code) => code < FIRST_SURROGATE || code > LAST_SURROGATE)
    .map((code) => String.fromCharCode(code));

/** Every BMP unit alone, inside a word, before a letter and after a space; astral samples likewise. */
const generatedTexts = (): string[] =>
  [...bmpUnits(), ...ASTRAL_SAMPLES].flatMap((character) => [character, `a${character}b`, `${character}a`, `x ${character}`, `Σ${character}`]);

const MAPPINGS = { UPPER: excelUpper, LOWER: excelLower, PROPER: excelProper };

describe("one UTF-16 unit maps to one", () => {
  const texts = generatedTexts();
  Object.entries(MAPPINGS).forEach(([name, map]) => {
    it(`${name} keeps the length in UTF-16 units of every generated text`, () => {
      const lengthChanged = texts.filter((text) => map(text).length !== text.length);
      assert.deepEqual(lengthChanged, []);
    });
    it(`${name} leaves characters outside the BMP as they are`, () => {
      const astralMoved = ASTRAL_SAMPLES.filter((astral) => !map(`a${astral}b`).includes(astral));
      assert.deepEqual(astralMoved, []);
    });
  });
  it("UPPER and LOWER give what they are given again", () => {
    const unstable = texts.filter((text) => excelUpper(excelUpper(text)) !== excelUpper(text) || excelLower(excelLower(text)) !== excelLower(text));
    assert.deepEqual(unstable, []);
  });
});

describe("the rules read from Excel's answers", () => {
  it("a character whose full mapping is longer takes its simple one, or stays", () => {
    assert.equal(excelUpper("ßﬁŉǰ"), "ßﬁŉǰ");
    assert.equal(excelUpper("ᾳᾀῃῳ"), "ᾼᾈῌῼ");
    assert.equal(excelLower("İ"), "i");
  });
  it("ẞ and Georgian Mkhedruli / Mtavruli have no other case", () => {
    assert.equal(excelLower("ẞ"), "ẞ");
    assert.equal(excelUpper("ქართ"), "ქართ");
    assert.equal(excelLower("ᲥᲐᲠᲗ"), "ᲥᲐᲠᲗ");
  });
  it("UPPER drops a Greek tonos and keeps a dialytika; a capital with tonos stays", () => {
    assert.equal(excelUpper("άέήίόύώ"), "ΑΕΗΙΟΥΩ");
    assert.equal(excelUpper("ΐΰϊ"), "ΪΫΪ");
    assert.equal(excelUpper("Ά"), "Ά");
  });
  it("a capital sigma is final unless a letter or digit follows it before white space or the end", () => {
    assert.equal(excelLower("Σ"), "ς");
    assert.equal(excelLower("ΑΣ. ΑΣ, ΑΣ\tΑ"), "ας. ας, ας\tα");
    assert.equal(excelLower("ΑΣ.Α ΑΣ1 ΑΣ(Α"), "ασ.α ασ1 ασ(α");
    assert.equal(excelLower("ΣΣΣ"), "σσς");
  });
  it("a text of sigmas as long as a cell holds lowers to small sigmas and one final", () => {
    const longest = 32767;
    assert.equal(excelLower("Σ".repeat(longest)), `${"σ".repeat(longest - 1)}ς`);
  });
  it("PROPER lowers, then raises a letter that starts a word", () => {
    assert.equal(excelProper("İSTANBUL"), "Istanbul");
    assert.equal(excelProper("ⒶⒷc ⅰx"), "ⓐⓑC ⅰX");
    assert.equal(excelProper("άΑ ΑΣ"), "Άα Ας");
    assert.equal(excelProper("éclair o'neil"), "Éclair O'Neil");
  });
  it("PROPER leaves a letter outside the BMP as it is and still counts it as a letter", () => {
    assert.equal(excelProper("𐐨a 𠀀b"), "𐐨a 𠀀b");
  });
  it("an empty text stays empty", () => {
    Object.values(MAPPINGS).forEach((map) => assert.equal(map(""), ""));
  });
});

describe("UPPER, LOWER and PROPER against Excel's recorded answers", () => {
  recordedCases("case-mapping-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
