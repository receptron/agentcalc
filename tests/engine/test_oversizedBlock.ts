// A table argument too large to lay out is kept as its stored cells (oversizedBlock.ts): its first error cell still
// answers, as a line it is #VALUE! and as a table #NUM!. ANOVA.RM, MANOVA, BOXM.TEST, HOTELLING.TEST and
// MAUCHLY.TEST answered #ERROR! on such a reference, where laying it out threw.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gridUnlessOversized, laidOutRows, oversizedLineOf } from "../../src/engine/functions/oversizedBlock.ts";
import { isTooLargeToLayOut } from "../../src/engine/functions/completeRows.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import { NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

const COLUMNS = 16384;
const LAID_OUT: CellArray = [[1, 2]];
const lastLaidOutRows = (): number => {
  const rows = Array.from({ length: COLUMNS }, (_, at) => at + 1).find((count) => isTooLargeToLayOut(count, COLUMNS));
  return (rows ?? 1) - 1;
};
const stored = (rows: number, columns = COLUMNS, extra: Partial<SparseGrid> = {}): SparseGrid => ({
  size: rows * columns,
  columns,
  places: [0],
  values: [1],
  ...extra,
});
const read = (grid: SparseGrid | null | undefined): CellArray | SparseGrid => gridUnlessOversized(grid, () => LAID_OUT);
const flatLine = (grid: CellArray): CellValue[] => grid.flat();

describe("gridUnlessOversized", () => {
  it("lays out a reference with no stored read, one at the cap, one with no columns and one with fillers", () => {
    const atCap = lastLaidOutRows();
    assert.ok(atCap > 0 && !isTooLargeToLayOut(atCap, COLUMNS) && isTooLargeToLayOut(atCap + 1, COLUMNS));
    [null, undefined, stored(atCap), stored(atCap + 1, 0), stored(atCap + 1, COLUMNS, { fillers: [""] })].forEach((grid) => assert.equal(read(grid), LAID_OUT));
  });

  it("keeps the stored cells of a block one row past the cap, without laying it out", () => {
    const grid = stored(lastLaidOutRows() + 1);
    assert.equal(
      gridUnlessOversized(grid, () => assert.fail("laid out")),
      grid,
    );
  });
});

describe("a block too large to lay out, read as a line or a table", () => {
  const oversized = stored(lastLaidOutRows() + 1);

  it("is #VALUE! as a line and #NUM! as a table", () => {
    assert.equal(oversizedLineOf(oversized, flatLine), VALUE_ERROR);
    assert.equal(laidOutRows(oversized), NUM_ERROR);
  });

  it("passes a laid-out block through unchanged", () => {
    assert.deepEqual(oversizedLineOf(LAID_OUT, flatLine), [1, 2]);
    assert.equal(laidOutRows(LAID_OUT), LAID_OUT);
  });
});

const BLOCK = "S!A1:XFD262144";
const COLUMN = "S!A1:A1048576";
const ROWS: { v: StoredCellValue }[][] = [
  [{ v: 1 }, { v: 2 }],
  [{ v: 3 }, { v: 5 }],
  [{ v: 4 }, { v: 4 }],
];
const SHEET: SheetData[] = [{ name: "S", data: ROWS }];
const answersOf = (formulas: readonly string[], sheet = SHEET): CellValue[] =>
  valuesOn(
    sheet,
    formulas.map((formula) => `=${formula}`),
  );

describe("the repeated-measures and multivariate tests on a block too large to lay out", () => {
  it("answer #VALUE! where the block must be one row or one column, as a small block does", () => {
    const formulas = [`ANOVA.RM(${BLOCK},${BLOCK},${BLOCK})`, `MANOVA(${BLOCK},${BLOCK})`, `BOXM.TEST(${BLOCK},${BLOCK})`];
    assert.deepEqual(
      answersOf(formulas),
      formulas.map(() => VALUE_ERROR.code),
    );
  });

  it("answer #NUM! where the block is read as a table", () => {
    const formulas = [
      `MANOVA(${BLOCK},${COLUMN})`,
      `BOXM.TEST(${BLOCK},${COLUMN})`,
      `HOTELLING.TEST(${BLOCK})`,
      `HOTELLING.TEST(S!A1:B3,${BLOCK})`,
      `MAUCHLY.TEST(${BLOCK})`,
    ];
    assert.deepEqual(
      answersOf(formulas),
      formulas.map(() => NUM_ERROR.code),
    );
  });

  it("answer the block's first error cell before either", () => {
    const sheet: SheetData[] = [{ name: "S", data: [...ROWS, [{ v: 1 }, { v: "=NA()" }]] }];
    const formulas = [
      `ANOVA.RM(${BLOCK},${BLOCK},${BLOCK})`,
      `MANOVA(${BLOCK},${COLUMN})`,
      `BOXM.TEST(${COLUMN},${BLOCK})`,
      `HOTELLING.TEST(${BLOCK})`,
      `MAUCHLY.TEST(${BLOCK})`,
    ];
    assert.deepEqual(
      answersOf(formulas, sheet),
      formulas.map(() => NA_ERROR.code),
    );
  });
});
