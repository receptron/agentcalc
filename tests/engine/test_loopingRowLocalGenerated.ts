// A SUMPRODUCT expression over tall ranges past the sheet is evaluated over its ranges cut past the sheet
// even when a formula in them is still being calculated (a circular reference) or not calculated yet, and
// in the calculations that trace reads to find loops. Over generated workbooks whose SUMPRODUCTs stand
// inside their own ranges, every formula cell, error and loop must come out as for the same sheets
// written out with blank cells, where every range lies inside the sheet and is read in full.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { paddedWorkbook, type GeneratedSheet } from "./gridReadGenerator.ts";
import { loopingRowLocalWorkbook } from "./loopingRowLocalGenerator.ts";
import { PADDED_COLUMNS, PADDED_ROWS } from "./rowLocalGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 4;

/** Each sheet's formula cells' answers, errors and loops. */
function formulaResults(sheets: GeneratedSheet[]) {
  return new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets)).map(({ data, formulas, errors, circularLoops }) => ({
    answers: formulas.map(({ cell }) => data[cell.row]?.[cell.col]),
    errors,
    circularLoops,
  }));
}

describe("generated SUMPRODUCT expressions standing inside their own tall ranges", () => {
  it(`answer, report and loop as the same sheets written out with blank cells (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const sheets = loopingRowLocalWorkbook(seededRandom(seed));
      assert.deepEqual(formulaResults(sheets), formulaResults(paddedWorkbook(sheets, PADDED_ROWS, PADDED_COLUMNS)), `seed ${seed}`);
    });
  });
});

const TALL_ROWS = 6000;
const formula = (text: string) => ({ v: text });
const PADDED_TALL_ROWS = TALL_ROWS + 100;

describe("a SUMPRODUCT over a tall column standing in its own range", () => {
  it("answers #REF! for the loop and for every formula reading it, as when written out in full; a sheet without a loop answers its sums", () => {
    const sheets: GeneratedSheet[] = [
      {
        name: "Sheet1",
        data: [
          [1, 2, null, null, null, null, null, formula(`=SUMPRODUCT((A1:A${TALL_ROWS}>0)*B1:B${TALL_ROWS})`)],
          [3, 4],
          ["x", 5],
          [formula(`=SUMPRODUCT(--(A1:A${TALL_ROWS}>0))`)],
        ],
      },
      { name: "Sheet2", data: [[formula("=Sheet1!H1")]] },
      {
        name: "Sheet3",
        data: [[1, null, null, formula(`=SUMPRODUCT(--(A1:A${TALL_ROWS}>0))`)], [2]],
      },
    ];
    const results = formulaResults(sheets);
    assert.deepEqual(results, formulaResults(paddedWorkbook(sheets, PADDED_TALL_ROWS, PADDED_COLUMNS)));
    assert.deepEqual(
      results.map(({ answers }) => answers),
      [["#REF!", "#REF!"], ["#REF!"], [2]],
    );
  });
});
