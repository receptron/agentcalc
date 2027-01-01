// AGGREGATE's array form on its own sheet may spill into the reference it reads, so every place of the reference was
// checked, each noting a read for loop detection: over a reference too large to lay out it ran without answering. A
// span of places past the sheet is now asked at its first place, that read standing for all of them, once the places
// before it in its row are checked (#936).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

// Generous: checking every place of the reference took longer than a test may run.
const QUICK_MS = 20_000;
const FORMULAS = ["AGGREGATE(14,6,@,1)", "AGGREGATE(15,6,@,2)", "AGGREGATE(14,7,@,1)", "AGGREGATE(16,3,@,0.5)", "AGGREGATE(14,4,@,{1;2})"];
const WHOLE_SHEET_BELOW = "A2:XFD1048576";
const LAID_OUT_BELOW = "A2:E60";

/** The sheet's cells and the loops it found, calculated. */
function calculated(sheet: SheetData): { data: CellValue[][]; loops: number } {
  const [result] = new SpreadsheetEngine().calculateWorkbook([sheet]);
  return { data: result?.data ?? [], loops: result?.circularLoops?.length ?? 0 };
}

/** `formula` in A1 of a sheet holding a few values, nested totals and errors below it, rows 3 and 8 to 40 hidden. */
const ownSheet = (formula: string): SheetData => ({
  name: "S",
  data: [[{ v: formula }, 7], [1, 2], [{ v: "=1/0" }, 4, { v: "=SUBTOTAL(9,A2:B2)" }], [5]],
  hiddenRows: [
    { first: 2, last: 2 },
    { first: 7, last: 39 },
  ],
});

describe("AGGREGATE's array form over a reference on its own sheet (#936)", () => {
  it("answers over the whole sheet below it as over the same cells laid out, at once", () => {
    const started = Date.now();
    const over = (reference: string): ReturnType<typeof calculated>[] =>
      FORMULAS.map((formula) => calculated(ownSheet(`=${formula.replaceAll("@", reference)}`)));
    assert.deepEqual(over(WHOLE_SHEET_BELOW), over(LAID_OUT_BELOW));
    assert.ok(Date.now() - started < QUICK_MS, `took ${Date.now() - started} ms`);
  });

  // A defined name answers a table the sheet's spill candidates do not show, so the cell is checked before it spills.
  it("checks each place on its own where a check before it in the row spilled a table there", () => {
    const names = [{ name: "MyArray", refersTo: "={1,2,#N/A}" }];
    const answers = [
      calculated({ name: "S", data: [[{ v: "=AGGREGATE(14,6,A2:C2,1)" }], [{ v: "=MyArray" }]], names }).data[0],
      calculated({ name: "S", data: [[{ v: "=AGGREGATE(14,6,A2:D2,1)" }], [{ v: "=1/0" }, { v: "=MyArray" }]], names }).data[0],
      new SpreadsheetEngine().calculateWorkbook([
        { name: "F", data: [[{ v: "=AGGREGATE(9,6,S!A2:C2)" }]] },
        { name: "S", data: [[], [{ v: "=MyArray" }]], names },
      ])[0]?.data[0],
    ];
    assert.deepEqual(answers, [[2], [2], [3]]);
  });

  // The answers main gave when it checked every place.
  it("finds a loop where its table spills into a place past the sheet a check read, and only there", () => {
    const answers = [
      // Row 3 is hidden: option 3 reads each place for a nested total before leaving the row out, so the table read C3.
      calculated({ name: "S", data: [[5, { v: "=AGGREGATE(14,3,A3:D30,{1;2;3})" }]], hiddenRows: [{ first: 2, last: 2 }] }),
      // Option 5 leaves the hidden row out unread, so spilling into A2 closes no loop.
      calculated({ name: "S", data: [[{ v: "=AGGREGATE(14,5,A2:C30,{1;2})" }, 5]], hiddenRows: [{ first: 1, last: 1 }] }),
      // A3 reads B3, the first place of the span B3:F3, but not C3, where the table spills: A3 is on no loop.
      calculated({ name: "S", data: [["", "", { v: "=AGGREGATE(14,6,A3:F3,{1;2;3})" }], [], [{ v: "=B3" }]] }),
    ];
    assert.deepEqual(answers, [
      { data: [[5, "#REF!"]], loops: 1 },
      { data: [["#NUM!", 5], ["#NUM!"]], loops: 0 },
      { data: [["", "", "#REF!"], [], [0]], loops: 1 },
    ]);
  });
});
