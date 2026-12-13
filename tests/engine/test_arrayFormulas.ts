// Array formulas entered with Ctrl+Shift+Enter: the answer fitted to the range (arrayFormulaFit.ts), the
// ranges read from a sheet (arrayFormulaRanges.ts), and the engine filling a range with its formula's answer.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateSheet, type CellValue, type SheetData } from "../../src/engine/index.ts";
import { fittedAnswer } from "../../src/engine/arrayFormulaFit.ts";
import { arrayFormulaRangeOf, arrayFormulaRanges, arrayRangeText } from "../../src/engine/arrayFormulaRanges.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NAME_ERROR, REF_ERROR, SPILL_ERROR, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray } from "../../src/engine/types.ts";

const NA = NA_ERROR;

describe("fittedAnswer: an answer fitted to an array formula's range, as Excel fits it", () => {
  it("fills the range with a single value", () => {
    assert.deepEqual(fittedAnswer(123, { rows: 4, columns: 1 }), [[123], [123], [123], [123]]);
    assert.deepEqual(fittedAnswer("x", { rows: 2, columns: 2 }), [
      ["x", "x"],
      ["x", "x"],
    ]);
    assert.deepEqual(fittedAnswer([[7]], { rows: 1, columns: 3 }), [[7, 7, 7]]);
  });

  it("repeats one row down the range and one column across it", () => {
    assert.deepEqual(fittedAnswer([[1, 2]], { rows: 3, columns: 2 }), [
      [1, 2],
      [1, 2],
      [1, 2],
    ]);
    assert.deepEqual(fittedAnswer([[1], [2]], { rows: 2, columns: 3 }), [
      [1, 1, 1],
      [2, 2, 2],
    ]);
  });

  it("answers #N/A past the answer's size where it is not repeated", () => {
    assert.deepEqual(fittedAnswer([[1, 2]], { rows: 1, columns: 4 }), [[1, 2, NA, NA]]);
    assert.deepEqual(fittedAnswer([[1], [2]], { rows: 3, columns: 1 }), [[1], [2], [NA]]);
    assert.deepEqual(
      fittedAnswer(
        [
          [1, 2],
          [3, 4],
        ],
        { rows: 3, columns: 3 },
      ),
      [
        [1, 2, NA],
        [3, 4, NA],
        [NA, NA, NA],
      ],
    );
  });
});

describe("fittedAnswer: an answer fitted to an array formula's range, as Excel fits it", () => {
  it("cuts an answer larger than the range to its top-left part", () => {
    assert.deepEqual(
      fittedAnswer(
        [
          [1, 2, 3],
          [4, 5, 6],
        ],
        { rows: 1, columns: 2 },
      ),
      [[1, 2]],
    );
  });

  it("keeps errors as elements, and reads a ragged row's missing cells and an empty answer as #N/A", () => {
    assert.deepEqual(fittedAnswer(DIV_ZERO_ERROR, { rows: 2, columns: 1 }), [[DIV_ZERO_ERROR], [DIV_ZERO_ERROR]]);
    assert.deepEqual(fittedAnswer([[1, 2], [3]], { rows: 2, columns: 2 }), [
      [1, 2],
      [3, NA],
    ]);
    assert.deepEqual(fittedAnswer([], { rows: 1, columns: 2 }), [[NA, NA]]);
    assert.deepEqual(fittedAnswer([[]], { rows: 2, columns: 1 }), [[NA], [NA]]);
    assert.deepEqual(fittedAnswer(5, { rows: 0, columns: 3 }), []);
  });

  // Generator: answers of 0–3 rows and 0–3 columns (ragged rows included) and ranges of 1–4 by 1–4.
  // Property: the fit is exactly the range's size, and each cell is the answer's element its row and column
  // pick (the only one along a size-1 dimension), or #N/A where there is none.
  it("holds Excel's rule over generated answers and ranges (seed printed)", () => {
    const seed = Number(process.env["ARRAY_FIT_SEED"] ?? Date.now() % 100_000);
    console.log(`ARRAY_FIT_SEED=${seed}`);
    const random = mulberry32(seed);
    const pick = (limit: number): number => Math.floor(random() * limit);
    Array.from({ length: 500 }).forEach((_, round) => {
      const answer: CellArray = Array.from({ length: pick(4) }, (__, r) => Array.from({ length: pick(4) }, (___, c) => r * 10 + c + round));
      const shape = { rows: 1 + pick(4), columns: 1 + pick(4) };
      const fitted = fittedAnswer(answer, shape);
      const width = Math.max(0, ...answer.map((cells) => cells.length));
      assert.equal(fitted.length, shape.rows);
      fitted.forEach((cells, r) => {
        assert.equal(cells.length, shape.columns);
        cells.forEach((value, c) => {
          const answerRow = answer.length === 1 ? 0 : r;
          const answerCol = width === 1 ? 0 : c;
          const expected: CellValue = answerRow < answer.length && answerCol < width ? (answer[answerRow]?.[answerCol] ?? NA) : NA;
          assert.deepEqual(value, expected, `seed ${seed} round ${round} at ${r},${c}`);
        });
      });
    });
  });
});

/** A small seeded generator, so a failing round can be replayed. */
function mulberry32(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (state.value + 0x6d2b79f5) >>> 0;
    const mixed = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
    const scrambled = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((scrambled ^ (scrambled >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe("arrayFormulaRanges: a sheet's array formula ranges", () => {
  it("reads a range, a single cell, `$` anchors, any case and either corner order", () => {
    assert.deepEqual(arrayFormulaRangeOf("C2:C5"), { row: 1, col: 2, rows: 4, columns: 1 });
    assert.deepEqual(arrayFormulaRangeOf("c1"), { row: 0, col: 2, rows: 1, columns: 1 });
    assert.deepEqual(arrayFormulaRangeOf(" $B$3:A1 "), { row: 0, col: 0, rows: 3, columns: 2 });
  });

  it("reads nothing from a non-range, a sheet-qualified range or one off the grid", () => {
    [undefined, null, 7, "", "A", "1:3", "A:A", "Sheet1!A1:B2", "A1:B2:C3", "A0", "A1:XFE1", "A1048577"].forEach((written) =>
      assert.equal(arrayFormulaRangeOf(written), null, String(written)),
    );
  });

  it("keys ranges by their top-left cell, the first entry for a cell winning, malformed lists read as none", () => {
    const ranges = arrayFormulaRanges(["C2:C5", 3, "C2:D9", "A1"]);
    assert.deepEqual([...ranges.keys()], ["1,2", "0,0"]);
    assert.equal(ranges.get("1,2")?.rows, 4);
    assert.equal(arrayFormulaRanges("C2:C5").size, 0);
    assert.equal(arrayFormulaRanges(undefined).size, 0);
  });

  it("writes a range as Excel writes an array formula's ref", () => {
    assert.equal(arrayRangeText({ row: 1, col: 2, rows: 4, columns: 1 }), "C2:C5");
    assert.equal(arrayRangeText({ row: 0, col: 0, rows: 1, columns: 1 }), "A1");
  });
});

const calculated = (sheet: SheetData, others: SheetData[] = []): CellValue[][] => calculateSheet(sheet, [sheet, ...others], { skipFormatting: true }).data;
const column = (grid: CellValue[][], col: number, rows: number): CellValue[] => Array.from({ length: rows }, (_, row) => grid[row]?.[col] ?? null);

describe("the engine answering an array formula over its range", () => {
  it("fills the range with one value (IronCalc spill_operator.xlsx: {=123} over C2:C5, SUM(C2#) 492)", () => {
    const sheet: SheetData = { name: "S", data: [[], [null, null, { v: "=123" }, null, null, null, { v: "=SUM(C2#)" }]], arrayFormulas: ["C2:C5"] };
    const grid = calculated(sheet);
    assert.deepEqual(column(grid, 2, 5), [null, 123, 123, 123, 123]);
    assert.equal(grid[1]?.[6], 492);
  });

  it("fits a table: never spilling past the range, #N/A past the answer", () => {
    const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [null, { v: "=A1:A3*2" }]];
    const short = calculated({ name: "S", data, arrayFormulas: ["B4:B5"] });
    assert.deepEqual(column(short, 1, 7), [null, null, null, 2, 4, null, null]);
    const long = calculated({ name: "S", data, arrayFormulas: ["B4:C8"] });
    assert.deepEqual(column(long, 1, 9), [null, null, null, 2, 4, 6, NA, NA, null]);
    assert.deepEqual(column(long, 2, 9), [null, null, null, 2, 4, 6, NA, NA, null]);
  });

  it("keeps the dynamic spill for a formula whose cell is not an array formula's", () => {
    const data = [[{ v: 1 }], [{ v: 2 }], [{ v: "=A1:A2*2" }]];
    assert.deepEqual(column(calculated({ name: "S", data }), 0, 4), [1, 2, 2, 4]);
    assert.deepEqual(column(calculated({ name: "S", data, arrayFormulas: ["B1:B2"] }), 0, 4), [1, 2, 2, 4]);
  });

  it("shows only the first element in a one-cell array formula", () => {
    const data = [[{ v: 5 }, { v: 6 }], [{ v: "=A1:B1*2" }]];
    assert.deepEqual(calculated({ name: "S", data, arrayFormulas: ["A2"] })[1], [10]);
    assert.deepEqual(calculated({ name: "S", data })[1], [10, 12]);
  });

  it("fills the range with an error the formula answers or fails with", () => {
    const divided = calculated({ name: "S", data: [[{ v: "=1/0" }]], arrayFormulas: ["A1:A2"] });
    assert.deepEqual(column(divided, 0, 2), [DIV_ZERO_ERROR, DIV_ZERO_ERROR]);
    const unknown = calculated({ name: "S", data: [[{ v: "=NO.SUCH.FUNCTION()" }]], arrayFormulas: ["A1:B1"] });
    assert.ok(isSpreadsheetErrorValue(unknown[0]?.[0]) && isSpreadsheetErrorValue(unknown[0]?.[1]));
    assert.deepEqual(unknown[0]?.[1], unknown[0]?.[0]);
    assert.deepEqual(unknown[0]?.[0], NAME_ERROR);
  });

  it("fills the range with #REF! when the formula is on a circular reference, its own range included", () => {
    [[{ v: "=A1" }], [{ v: "=A2+1" }], [{ v: "=B1" }, { v: "=A1" }]].forEach((first) => {
      const grid = calculated({ name: "S", data: [first, [null]], arrayFormulas: ["A1:A2"] });
      assert.deepEqual(column(grid, 0, 2), [REF_ERROR, REF_ERROR], JSON.stringify(first));
    });
  });

  it("is blocked by a value written in its range, as a dynamic array is", () => {
    const grid = calculated({ name: "S", data: [[{ v: "=7" }], [null], [{ v: "typed" }]], arrayFormulas: ["A1:A3"] });
    assert.deepEqual(column(grid, 0, 3), [SPILL_ERROR, null, "typed"]);
  });

  it("is calculated before a formula above it reads a cell of its range, here or from another sheet", () => {
    const sheet: SheetData = { name: "S", data: [[{ v: "=B3+1" }], [null, { v: "=40" }]], arrayFormulas: ["B2:B3"] };
    assert.equal(calculated(sheet)[0]?.[0], 41);
    const reader: SheetData = { name: "R", data: [[{ v: "=S!B3*2" }]] };
    assert.equal(calculateSheet(reader, [reader, sheet], { skipFormatting: true }).data[0]?.[0], 80);
  });

  it("does nothing for a range whose top-left cell holds no formula", () => {
    const grid = calculated({ name: "S", data: [[{ v: 3 }], [{ v: "=A1" }]], arrayFormulas: ["A1:A3"] });
    assert.deepEqual(column(grid, 0, 3), [3, 3, null]);
  });
});
