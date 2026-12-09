// A range on a sheet that does not exist is #REF!, as a single cell there already was (#527): `=SUM(Nope!A1:A2)`
// was 0 and `=ROWS(Nope!A1:A2)` 2. Rerun the generated check with MISSING_SHEET_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { computedRangeError, type RangeReading } from "../../src/engine/rangeArguments.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

/** The answer of `formula`, in a workbook whose sheets are S (where it stands), Data and My Sheet. */
function answer(formula: string): CellValue {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    {
      name: "S",
      data: [
        [{ v: 1 }, { v: formula }],
        [{ v: 2 }, { v: "" }],
      ],
    },
    { name: "Data", data: [[{ v: 5 }], [{ v: 6 }]] },
    { name: "My Sheet", data: [[{ v: 9 }], [{ v: "" }]] },
  ]);
  return sheet?.data[0]?.[1] ?? "";
}

const reading = (sheetNames?: readonly string[]): RangeReading => ({
  referenceOf: (arg) => (arg === 'INDIRECT("Nope!A1")' ? "Nope!A1" : null),
  decidedAhead: () => true,
  evaluate: () => 0,
  sheetNames,
});

describe("computedRangeError on a sheet that does not exist", () => {
  it("answers #REF! for a written or named reference, a union piece included", () => {
    const sheets = ["S", "Data"];
    assert.equal(computedRangeError("Nope!A1:A2", reading(sheets)), "#REF!");
    assert.equal(computedRangeError("'No pe'!A:A", reading(sheets)), "#REF!");
    assert.equal(computedRangeError("(A1,Nope!B2)", reading(sheets)), "#REF!");
    assert.equal(computedRangeError('INDIRECT("Nope!A1")', reading(sheets)), "#REF!");
  });

  it("answers nothing for a sheet the workbook has, in any case, and when no sheets are known", () => {
    assert.equal(computedRangeError("data!A1:A2", reading(["S", "Data"])), undefined);
    assert.equal(computedRangeError("A1:A2", reading(["S", "Data"])), undefined);
    assert.equal(computedRangeError("Nope!A1:A2", reading()), undefined);
  });
});

describe("a range on a sheet that does not exist", () => {
  it("is #REF! where a function reads its values", () => {
    ["=SUM(Nope!A1:A2)", "=SUM(Nope!A1)", "=COUNTA(Nope!A1:A2)", "=COUNTIF(Nope!A1:A2,1)", "=AVERAGE(Nope!A1:A2)", "=MAX('No pe'!A1:A2)"].forEach((formula) =>
      assert.equal(answer(formula), "#REF!", formula),
    );
    assert.equal(answer('=TEXTJOIN(",",TRUE,Nope!A1:A2)'), "#REF!");
    assert.equal(answer("=SUMIF(A1:A2,1,Nope!A1:A2)"), "#REF!");
  });

  it("is #REF! where a function measures the reference", () => {
    ["=ROWS(Nope!A1:A2)", "=ROWS(Nope!A:A)", "=COLUMNS((Nope!A1,A2))", "=ROW(Nope!A2)", "=OFFSET(Nope!A1,0,0)"].forEach((formula) =>
      assert.equal(answer(formula), "#REF!", formula),
    );
  });

  it("is #REF! through INDIRECT", () => {
    assert.equal(answer('=SUM(INDIRECT("Nope!A1:A2"))'), "#REF!");
    assert.equal(answer('=ROWS(INDIRECT("Nope!A1:A2"))'), "#REF!");
  });

  it("is an error IFERROR catches, and is not read in a branch not taken", () => {
    assert.equal(answer('=IFERROR(SUM(Nope!A1:A2),"e")'), "e");
    assert.equal(answer("=ISERROR(SUM(Nope!A1:A2))"), true);
    assert.equal(answer("=IF(FALSE,SUM(Nope!A1:A2),9)"), 9);
  });

  it("leaves a sheet the workbook has, named in another case or quoted", () => {
    assert.equal(answer("=SUM(data!A1:A2)"), 11);
    assert.equal(answer("=ROWS(DATA!A1:A2)"), 2);
    assert.equal(answer("=SUM('my sheet'!A1:A2)"), 9);
    assert.equal(answer("=COUNTA('My Sheet'!A1:A2)"), 1);
  });
});

// Each reads the range `#` as values or as a reference.
const READERS = [
  "SUM(#)",
  "COUNTA(#)",
  "COUNT(#)",
  "AVERAGE(#)",
  "MIN(#)",
  'COUNTIF(#,">0")',
  "SUMIF(#,1)",
  "ROWS(#)",
  "COLUMNS(#)",
  "ROW(#)",
  "INDEX(#,1)",
  "MATCH(5,#,0)",
  "VLOOKUP(5,#,1,0)",
  "COUNTBLANK(#)",
  "SUMPRODUCT(#)",
  'TEXTJOIN(",",TRUE,#)',
];
const MISSING = ["Nope", "'No pe'", "Dat", "'My  Sheet'"];
const AREAS = ["A1", "A1:A2", "A1:B2", "A:A", "1:2"];
const GENERATED = 200;
const baseSeed = Number(process.env["MISSING_SHEET_SEED"] ?? Date.now() % 1_000_000);

describe(`a reference to a sheet that does not exist is #REF! for every reader (seed ${baseSeed})`, () => {
  it("for generated readers, sheets and areas", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED }).forEach(() => {
      const formula = `=${pick(random, READERS).replace("#", `${pick(random, MISSING)}!${pick(random, AREAS)}`)}`;
      assert.equal(answer(formula), "#REF!", `seed ${baseSeed}: ${formula}`);
    });
  });
});
