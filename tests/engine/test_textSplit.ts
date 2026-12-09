// TEXTSPLIT (#374): text cut into rows, then each row into columns, at delimiters that may be lists.
// The generated check: joining the pieces back with the one delimiter used gives the text again, and
// with ignore_empty no piece is empty. Rerun with TEXTSPLIT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { splitText, type SplitRule } from "../../src/engine/functions/text-split-math.ts";
import { NA_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const rule = (overrides: Partial<SplitRule>): SplitRule => ({
  columnDelimiters: [","],
  rowDelimiters: [],
  ignoreEmpty: false,
  ignoreCase: false,
  padWith: NA_ERROR,
  ...overrides,
});

/** The table, or the code of the error it is. */
const answer = (value: CellValue[][] | SpreadsheetError): CellValue[][] | string => (isSpreadsheetErrorValue(value) ? value.code : value);

describe("splitText", () => {
  it("cuts columns, then rows, padding short rows", () => {
    assert.deepEqual(splitText("a,b,c", rule({})), [["a", "b", "c"]]);
    assert.deepEqual(splitText("a,b;c", rule({ rowDelimiters: [";"] })), [
      ["a", "b"],
      ["c", NA_ERROR],
    ]);
    assert.deepEqual(splitText("a,b;c", rule({ rowDelimiters: [";"], padWith: "-" })), [
      ["a", "b"],
      ["c", "-"],
    ]);
    assert.deepEqual(splitText("a;b", rule({ columnDelimiters: [], rowDelimiters: [";"] })), [["a"], ["b"]]);
  });

  it("takes several delimiters, case-insensitively when asked", () => {
    assert.deepEqual(splitText("a b-c", rule({ columnDelimiters: [" ", "-"] })), [["a", "b", "c"]]);
    assert.deepEqual(splitText("aXb", rule({ columnDelimiters: ["x"] })), [["aXb"]]);
    assert.deepEqual(splitText("aXb", rule({ columnDelimiters: ["x"], ignoreCase: true })), [["a", "b"]]);
  });

  it("keeps empty pieces unless told to drop them", () => {
    assert.deepEqual(splitText("a,,b", rule({})), [["a", "", "b"]]);
    assert.deepEqual(splitText("a,,b", rule({ ignoreEmpty: true })), [["a", "b"]]);
    assert.deepEqual(splitText("a;;b", rule({ rowDelimiters: [";"], ignoreEmpty: true })), [["a"], ["b"]]);
  });

  it("is #VALUE! with no delimiter, an empty one anywhere, or empty text, and #CALC! when nothing is left", () => {
    assert.equal(answer(splitText("abc", rule({ columnDelimiters: [""] }))), "#VALUE!");
    assert.equal(answer(splitText("abc", rule({ columnDelimiters: [] }))), "#VALUE!");
    assert.equal(answer(splitText("a,b", rule({ columnDelimiters: [",", ""] }))), "#VALUE!");
    assert.equal(answer(splitText("a,b", rule({ rowDelimiters: [""] }))), "#VALUE!");
    assert.equal(answer(splitText("", rule({}))), "#VALUE!");
    assert.equal(answer(splitText(",,", rule({ ignoreEmpty: true }))), "#CALC!");
  });

  it("answers a text without a delimiter whole", () => {
    assert.deepEqual(splitText("abc", rule({})), [["abc"]]);
  });
});

describe("TEXTSPLIT in a formula", () => {
  it("spills the table", () => {
    assert.deepEqual(spilledBeside('=TEXTSPLIT("a,b;c,d",",",";")', [[""]]), [
      ["a", "b"],
      ["c", "d"],
    ]);
    assert.deepEqual(spilledBeside('=TEXTSPLIT("a b-c",{" ","-"})', [[""]]), [["a", "b", "c"]]);
  });

  it("is read by the functions around it", () => {
    assert.equal(formulaValue('=COLUMNS(TEXTSPLIT("a,b,c",","))'), 3);
    assert.equal(formulaValue('=INDEX(TEXTSPLIT("a,b;c",",",";"),2,2)'), "#N/A");
  });

  it("pads with an error pad_with, and folds case without moving positions", () => {
    assert.deepEqual(spilledBeside('=TEXTSPLIT("a,b;c",",",";",,0,1/0)', [[""]]), [
      ["a", "b"],
      ["c", "#DIV/0!"],
    ]);
    assert.deepEqual(splitText("İAB", rule({ columnDelimiters: ["a"], ignoreCase: true })), [["İ", "B"]]);
  });

  it("answers an error in its text or a bad match_mode", () => {
    assert.equal(formulaValue('=TEXTSPLIT(1/0,",")'), "#DIV/0!");
    assert.equal(formulaValue('=TEXTSPLIT("a,b",",",,,2)'), "#VALUE!");
  });
});

const baseSeed = Number(process.env["TEXTSPLIT_SEED"] ?? Date.now() % 1_000_000);
const PIECES = ["a", "bc", "", "d e", "X"];

describe(`generated texts (seed ${baseSeed})`, () => {
  it("join back to the text, and drop only empty pieces", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const delimiter = pick(random, [",", ";", "--"]);
      const parts = Array.from({ length: 1 + Math.floor(random() * 5) }, () => pick(random, PIECES));
      const text = parts.join(delimiter);
      if (text === "") return assert.equal(answer(splitText(text, rule({ columnDelimiters: [delimiter] }))), "#VALUE!");
      const kept = splitText(text, rule({ columnDelimiters: [delimiter] }));
      assert.deepEqual(kept, [parts], `seed ${baseSeed}: ${JSON.stringify(text)}`);
      const dropped = splitText(text, rule({ columnDelimiters: [delimiter], ignoreEmpty: true }));
      const nonEmpty = parts.filter((part) => part !== "");
      const expected = nonEmpty.length === 0 ? "#CALC!" : [nonEmpty];
      assert.deepEqual(answer(dropped), expected, `seed ${baseSeed}: ${JSON.stringify(text)} ignoring empty`);
    });
  });
});
