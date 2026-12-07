// A blank array element (blankElement.ts) reads as a blank cell reads: "" where text is read (`&` joining it
// alone, CONCAT, TEXTJOIN, the text functions), 0 where a number is. The generated check: over sheets of
// blanks, empty text, numbers, text, logicals and an error, every reader answers alike for a call answering
// elements and for the references those elements stand for. Rerun with BLANK_ELEMENT_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankElementRead, BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { answersOn, generatedSheet, producers, readingPairs, type GeneratedSheet } from "./blankElementTextCases.ts";
import { seededRandom } from "./seededRandom.ts";

describe("blankElementRead", () => {
  it("reads a blank element as empty text where text is read", () => assert.equal(blankElementRead(BLANK_ELEMENT, "text"), ""));
  it("reads a blank element as 0 where a number is read", () => assert.equal(blankElementRead(BLANK_ELEMENT, "number"), 0));
  it("leaves every other value as it is, in both readings", () => {
    const others = [0, -1.5, "", "a", true, false, spreadsheetError("#N/A")];
    others.forEach((value) => {
      assert.equal(blankElementRead(value, "text"), value);
      assert.equal(blankElementRead(value, "number"), value);
    });
  });
});

const FIXED: GeneratedSheet = { cells: [1, "", 3, "", "a"], keys: [1, 2, 3, 4, 5] };

describe("blank elements read where text is read", () => {
  const cases: [string, unknown[]][] = [
    ['=INDEX(A1:A5,{2})&"x"', ["x"]],
    ['=INDEX(A2:B5,SEQUENCE(1),1)&"x"', ["x"]],
    ['=INDEX(A1:A5,{2;1})&"x"', ["x", "1x"]],
    ['=INDEX(SORT(A1:A3),3)&"x"', ["x"]],
    ['=-INDEX(SORT(A1:A3),3)&"x"', ["0x"]],
    ["=INDEX(SORT(A1:A3),3)+1", [1]],
    ['=SORT(A1:A3)&"x"', ["1x", "3x", "x"]],
    ["=CONCAT(SORT(A1:A3))", ["13"]],
    ['=TEXTJOIN(",",TRUE,SORT(A1:A3))', ["1,3"]],
    ['=TEXTJOIN(",",FALSE,SORT(A1:A3))', ["1,3,"]],
    ["=LEN(SORT(A1:A3))", [1, 1, 0]],
    ['=CONCATENATE(INDEX(A1:A5,{2}),"x")', ["x"]],
    ['=UPPER(INDEX(A1:A5,{2}))&"x"', ["x"]],
    ['=TEXT(INDEX(A1:A5,{2}),"0.0")', ["0.0"]],
    ["=ARABIC(INDEX(SORT(A1:A3),3))", [0]],
    ["=SORT(A1:A3)", [1, 3, 0]],
  ];
  const answers = answersOn(
    FIXED,
    cases.map(([formula, expected]) => ({ formula, spill: expected.length })),
  );
  cases.forEach(([formula, expected], at) => it(formula, () => assert.deepEqual(answers[at], expected)));
});

const SHEETS = 30;
const seed = Number(process.env.BLANK_ELEMENT_TEXT_SEED ?? Date.now() % 1_000_000);

describe(`blank elements over generated sheets (seed ${seed})`, () => {
  const random = seededRandom(seed);
  Array.from({ length: SHEETS }, () => generatedSheet(random)).forEach((sheet, index) => {
    it(`sheet ${index}: each reader answers for a producer as for the references its elements stand for`, () => {
      const pairs = producers(sheet, random).flatMap(readingPairs);
      const viaProducer = answersOn(
        sheet,
        pairs.map(({ viaProducer: formula, spill }) => ({ formula, spill })),
      );
      const viaElements = answersOn(
        sheet,
        pairs.flatMap(({ viaElements }) => viaElements.map((formula) => ({ formula, spill: 1 }))),
      ).flat();
      const offsets = pairs.reduce<number[]>((starts, pair, at) => [...starts, (starts[at] ?? 0) + pair.viaElements.length], [0]);
      pairs.forEach(({ viaProducer: formula, viaElements: written }, at) => {
        const expected = viaElements.slice(offsets[at], offsets[at + 1]);
        assert.deepEqual(viaProducer[at], expected, `${formula} vs ${written.join(" ")} beside ${JSON.stringify(sheet)}`);
      });
    });
  });
});
