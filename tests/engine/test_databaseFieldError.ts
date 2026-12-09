// How the database functions read their field argument: the pure rule (an error read through a reference), and a generated property over
// all twelve functions (a field referring to an error cell is #VALUE!, an error written in place is
// itself, a field referring to any other value answers as that value written in place).
// Generated cases print their seed; rerun one with DATABASE_FIELD_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readThroughReference } from "../../src/engine/functions/referencedError.ts";
import { REF_ERROR, spreadsheetError, SPREADSHEET_ERRORS, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valuesOf } from "./formulaColumns.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const EXCEL_ERRORS = SPREADSHEET_ERRORS.filter((code) => code !== "#ERROR!");

describe("readThroughReference", () => {
  it("reads a referenced cell's error, any of Excel's, as the error given", () => {
    EXCEL_ERRORS.forEach((code) => {
      assert.equal(readThroughReference(spreadsheetError(code), true, VALUE_ERROR), VALUE_ERROR, code);
      assert.equal(readThroughReference(spreadsheetError(code), true, REF_ERROR), REF_ERROR, code);
    });
  });

  it("keeps an error calculated in place, #ERROR! (the engine's refusal), and every value that is not an error", () => {
    SPREADSHEET_ERRORS.forEach((code) => assert.equal(readThroughReference(spreadsheetError(code), false, VALUE_ERROR), spreadsheetError(code), code));
    assert.equal(readThroughReference(spreadsheetError("#ERROR!"), true, VALUE_ERROR), spreadsheetError("#ERROR!"));
    [0, 2, -1.5, Number.NaN, true, false, "", "v", "x"].forEach((value) => {
      assert.equal(readThroughReference(value, true, VALUE_ERROR), value, `${String(value)} referenced`);
      assert.equal(readThroughReference(value, false, VALUE_ERROR), value, `${String(value)} written`);
    });
  });
});

const FUNCTIONS = ["DAVERAGE", "DCOUNT", "DCOUNTA", "DGET", "DMAX", "DMIN", "DPRODUCT", "DSTDEV", "DSTDEVP", "DSUM", "DVAR", "DVARP"];
const KEYS = ["k", "a", "b", "a"];
const VALUES = ["v", 10, 20, 30];
const CRITERIA = ["k", "a"];
/** Column D: the field's sources, an error cell or a value, each with the field written in place. */
const SOURCES: { cell: string; written: string; error?: string }[] = [
  { cell: "=NA()", written: "NA()", error: "#N/A" },
  { cell: "=1/0", written: "1/0", error: "#DIV/0!" },
  { cell: "=SQRT(-1)", written: "SQRT(-1)", error: "#NUM!" },
  { cell: '="a"+1', written: '"a"+1', error: "#VALUE!" },
  { cell: "2", written: "2" },
  { cell: "1", written: "1" },
  { cell: "3", written: "3" },
  { cell: "v", written: '"v"' },
  { cell: "x", written: '"x"' },
  { cell: "=TRUE", written: "TRUE" },
];
const CASES = 120;
const baseSeed = Number(process.env["DATABASE_FIELD_SEED"] ?? Date.now() % 1_000_000);

const call = (name: string, field: string): string => `=${name}(A1:B4,${field},C1:C2)`;

describe("the field argument of every database function", () => {
  it(`reads a referenced error as #VALUE!, a written error as itself, and any other value alike either way (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    const column = SOURCES.map(({ cell }) => cell);
    Array.from({ length: CASES }).forEach(() => {
      const name = pick(random, FUNCTIONS);
      const at = Math.floor(random() * SOURCES.length);
      const source = SOURCES[at] ?? { cell: "", written: "" };
      const [referenced, written] = valuesOf([call(name, `D${at + 1}`), call(name, source.written)], [KEYS, VALUES, CRITERIA, column]);
      const label = `${name} field ${source.cell} (seed ${baseSeed})`;
      assert.deepEqual(referenced, source.error === undefined ? written : "#VALUE!", `${label} referenced`);
      if (source.error !== undefined) assert.equal(written, source.error, `${label} written`);
    });
  });
});
