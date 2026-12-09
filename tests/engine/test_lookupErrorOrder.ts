// The order in which VLOOKUP, HLOOKUP and MATCH read their arguments: the pure rule for a value written
// where a table goes, and a generated property (the search comes before the index, so a missing key is
// #N/A whatever a referenced index holds; an index or match type referring to an error cell is #REF!;
// an error written as the index is calculated first and is the answer). Generated cases print their seed; rerun one with
// LOOKUP_ERROR_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { writtenTableAnswer } from "../../src/engine/functions/lookupWrittenTable.ts";
import { NA_ERROR, spreadsheetError, SPREADSHEET_ERRORS, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valuesOf } from "./formulaColumns.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("writtenTableAnswer", () => {
  it("is #VALUE! for text, empty text included", () => {
    ["c3", "", "Nothing", "1"].forEach((text) => assert.equal(writtenTableAnswer(text), VALUE_ERROR, text));
  });

  it("is #N/A for a number or a logical value, and an error is itself", () => {
    [0, 1, -2.5, true, false].forEach((value) => assert.equal(writtenTableAnswer(value), NA_ERROR, String(value)));
    SPREADSHEET_ERRORS.forEach((code) => assert.equal(writtenTableAnswer(spreadsheetError(code)), spreadsheetError(code), code));
  });
});

/** Columns A:C hold a two-column table (keys 1, 2, 4 in A) and its transpose in rows 5:6; column D
 *  holds the index sources. */
const KEYS = [1, 2, 4, "", 1, 10];
const VALUES = [10, 20, 40, "", 2, 20];
const THIRD = ["", "", "", "", 4, 40];
const SOURCES: { cell: string | number; written: string; error?: string }[] = [
  { cell: "=NA()", written: "NA()", error: "#N/A" },
  { cell: "=1/0", written: "1/0", error: "#DIV/0!" },
  { cell: '="a"+1', written: '"a"+1', error: "#VALUE!" },
  { cell: 1, written: "1" },
  { cell: 2, written: "2" },
  { cell: 3, written: "3" },
  { cell: 0, written: "0" },
  { cell: -1, written: "-1" },
  { cell: 9, written: "9" },
  { cell: "x", written: '"x"' },
];
const CALLS = [
  (key: string, index: string, exact: string): string => `VLOOKUP(${key},A1:B3,${index},${exact})`,
  (key: string, index: string, exact: string): string => `HLOOKUP(${key},A5:C6,${index},${exact})`,
];
const FOUND = ["1", "2", "4"];
const MISSING = ["3", '"zz"', "-5", "99"];
const CASES = 150;
const baseSeed = Number(process.env["LOOKUP_ERROR_ORDER_SEED"] ?? Date.now() % 1_000_000);

const answers = (formulas: string[]): unknown[] => valuesOf(formulas, [KEYS, VALUES, THIRD, SOURCES.map(({ cell }) => cell)]);

describe("VLOOKUP and HLOOKUP read the index after the search", () => {
  it(`answer #N/A for a missing key whatever the index; a found key reads a referenced error as #REF! (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const call = pick(random, CALLS);
      const at = Math.floor(random() * SOURCES.length);
      const source = SOURCES[at] ?? { cell: "", written: "" };
      const missing = random() < 0.5;
      const key = pick(random, missing ? MISSING : FOUND);
      const exact = pick(random, ["FALSE", "TRUE"]);
      const formulas = [call(key, `D${at + 1}`, exact), call(key, source.written, exact), call(key, "1", exact)].map((text) => `=${text}`);
      const [referenced, written, keyColumn] = answers(formulas);
      const label = `${formulas[0]} D${at + 1}=${String(source.cell)} (seed ${baseSeed})`;
      const found = keyColumn !== "#N/A";
      if (missing && exact === "FALSE") assert.equal(found, false, label);
      if (!found) assert.deepEqual([referenced, written], ["#N/A", source.error ?? "#N/A"], label);
      else assert.equal(referenced, source.error === undefined ? written : "#REF!", label);
    });
  });
});

describe("MATCH's match type referring to an error cell", () => {
  it("is #REF!; written in place, the error is itself", () => {
    SOURCES.filter(({ error }) => error !== undefined).forEach(({ written, error }, at) => {
      assert.deepEqual(answers([`=MATCH(2,A1:A3,D${at + 1})`, `=MATCH(2,A1:A3,${written})`]), ["#REF!", error], written);
    });
  });
});

describe("a value written where the table or lookup array goes", () => {
  it("is #VALUE! for text and #N/A for a number or a logical value", () => {
    const formulas = [
      '=MATCH("c3","c3",0)',
      '=MATCH("c3","c"&"3",0)',
      "=MATCH(1,1,0)",
      "=MATCH(TRUE,1=1,0)",
      '=VLOOKUP("a","Nothing",1)',
      "=HLOOKUP(1,3,1)",
      "=VLOOKUP(1,TRUE,1)",
    ];
    assert.deepEqual(answers(formulas), ["#VALUE!", "#VALUE!", "#N/A", "#N/A", "#VALUE!", "#N/A", "#N/A"]);
  });

  it("comes after an error written in a later argument, which Excel calculates first", () => {
    assert.deepEqual(answers(['=MATCH(4,"c"&"3",1/0)', '=VLOOKUP(99,"Nothing",1/0,TRUE)', "=HLOOKUP(1,3,1,NA())"]), ["#DIV/0!", "#DIV/0!", "#N/A"]);
  });

  it("leaves a written array constant and a one-cell reference searched", () => {
    assert.deepEqual(answers(["=MATCH(2,{1,2},0)", "=VLOOKUP(2,{1,10;2,20},2,FALSE)", "=MATCH(2,A2,0)"]), [2, 20, 1]);
  });
});
