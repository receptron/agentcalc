// An aggregate reading XLOOKUP whole keeps the call's #REF! when the return array names a sheet the workbook does not
// have, however that reference is reached; a return array on a sheet it has still lets if_not_found through on a miss.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

// A1 = 1 and B1 = 10 on sheet S, the only sheet.
const STORED_ROWS = [[{ v: 1 }, { v: 10 }]];

/** What each formula answers, one per row below the stored row of sheet S. */
function answersOnS(formulas: readonly string[]): CellValue[] {
  const data = [...STORED_ROWS, ...formulas.map((formula) => [{ v: `=${formula}` }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return formulas.map((_, row) => sheet?.data[STORED_ROWS.length + row]?.[0] ?? null);
}

const RETURN_WRAPPERS = ["%", "(%)", "IF(TRUE,%)", "CHOOSE(1,%)", "LET(q,%,q)", 'IF(TRUE,INDIRECT("%"))', "IFERROR(%,0)"];
const SHEETS = ["S", "s", "'S'", "Missing", "missing", "'Missing'"];
const LOOKUP_ARRAYS = ["A1", "(A1)", "IF(TRUE,A1)", "CHOOSE(1,A1)", "A1:A1"];
const LOOKUP_VALUES = ["1", "8"];
const AGGREGATES = ["SUM", "MAX", "COUNT"];

const CALLS = RETURN_WRAPPERS.flatMap((wrapper) =>
  SHEETS.flatMap((sheet) =>
    LOOKUP_ARRAYS.flatMap((lookupArray) => LOOKUP_VALUES.map((value) => `XLOOKUP(${value},${lookupArray},${wrapper.replace("%", `${sheet}!B1`)},99)`)),
  ),
);

/** What `aggregate` answers over the one value a call answers alone: an error stays that error. */
const aggregated = (aggregate: string, alone: CellValue): CellValue => {
  if (typeof alone !== "number") return alone;
  return aggregate === "COUNT" ? 1 : alone;
};

describe("an aggregate over XLOOKUP whose return array names a sheet", () => {
  it("answers what the call alone answers, for every wrapper, sheet name, lookup array and lookup value", () => {
    const alone = answersOnS(CALLS);
    const formulas = AGGREGATES.flatMap((aggregate) => CALLS.map((call) => `${aggregate}(${call})`));
    const expected = AGGREGATES.flatMap((aggregate) => alone.map((value) => aggregated(aggregate, value)));
    assert.deepEqual(answersOnS(formulas), expected);
  });

  it("keeps #REF! on a miss into a missing sheet, and the fallback into a sheet the workbook has", () => {
    const cases: readonly (readonly [string, CellValue])[] = [
      ['SUM(XLOOKUP(8,(A1),IF(TRUE,INDIRECT("Missing!B1")),99))', "#REF!"],
      ["SUM(XLOOKUP(8,IF(TRUE,A1),IF(TRUE,Missing!B1),99))", "#REF!"],
      ["SUM(XLOOKUP(8,(A1),LET(q,Missing!B1,q),99))", "#REF!"],
      ["SUM(XLOOKUP(8,IF(TRUE,A1),IF(TRUE,S!B1),99))", 99],
      ["SUM(XLOOKUP(1,IF(TRUE,A1),IF(TRUE,S!B1),99))", 10],
    ];
    assert.deepEqual(
      answersOnS(cases.map(([formula]) => formula)),
      cases.map(([, value]) => value),
    );
  });
});

// A pick reaching a hit through an empty cell a catcher names still keeps the #REF! of an unused missing-sheet branch.
describe("an aggregate over XLOOKUP picking through an empty cell beside a return array naming a missing sheet", () => {
  it("answers #REF! as the call alone does, with and without a fallback", () => {
    const data = [
      [{ v: 1 }, { v: 10 }],
      [{}, { v: 40 }],
    ];
    const calls = ["XLOOKUP(1,IFNA(A2,0),IF(TRUE,B2,Missing!A1),,1)", "XLOOKUP(IFNA(A2,0),A2,CHOOSE(1,B2,Missing!B1),,0)"];
    const formulas = calls.flatMap((call) => [call, call.replace(",,", ",99,")]).flatMap((call) => [`=${call}`, `=SUM(${call})`, `=ROWS(${call})`]);
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...data, ...formulas.map((formula) => [{ v: formula }])] }]);
    const answers = formulas.map((_, row) => sheet?.data[data.length + row]?.[0]);
    answers.forEach((answer, at) => assert.equal(answer, "#REF!", formulas[at]));
  });
});
