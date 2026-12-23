// A table argument too large to lay out is kept as its stored cells (oversizedBlock.ts): its first error cell still
// answers, as a line it is #VALUE! and as a table #NUM!. ANOVA.RM, MANOVA, BOXM.TEST, HOTELLING.TEST and
// MAUCHLY.TEST answered #ERROR! on such a reference, where laying it out threw.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gridUnlessOversized, laidOutRows, oversizedLineOf } from "../../src/engine/functions/oversizedBlock.ts";
import { isTooLargeToLayOut } from "../../src/engine/functions/completeRows.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";

const COLUMNS = 16384;
const LAID_OUT: CellArray = [[1, 2]];
const lastLaidOutRows = (): number => {
  const rows = Array.from({ length: COLUMNS }, (_, at) => at + 1).find((count) => isTooLargeToLayOut(count, COLUMNS));
  return (rows ?? 1) - 1;
};
const stored = (rows: number, extra: Partial<SparseGrid> = {}): SparseGrid => ({ size: rows * COLUMNS, columns: COLUMNS, places: [0], values: [1], ...extra });
const flatLine = (grid: CellArray): CellValue[] => grid.flat();

/** gridUnlessOversized over a reference of `rows` rows (none: no size), its stored read giving `grid`, and whether
 *  that read was asked for. */
function readOf(rows: number | null, grid: SparseGrid | null | undefined): { block: CellArray | SparseGrid; storedRead: boolean } {
  let storedRead = false;
  const block = gridUnlessOversized(
    rows === null ? null : { rows, columns: COLUMNS },
    () => {
      storedRead = true;
      return grid;
    },
    () => LAID_OUT,
  );
  return { block, storedRead };
}

describe("gridUnlessOversized", () => {
  const atCap = lastLaidOutRows();

  it("lays out a reference of no known size or one at the cap without reading its stored cells", () => {
    assert.ok(atCap > 0 && !isTooLargeToLayOut(atCap, COLUMNS) && isTooLargeToLayOut(atCap + 1, COLUMNS));
    [null, atCap].forEach((rows) => assert.deepEqual(readOf(rows, stored(atCap + 1)), { block: LAID_OUT, storedRead: false }));
  });

  it("keeps the stored cells of a reference one row past the cap", () => {
    const grid = stored(atCap + 1);
    assert.deepEqual(readOf(atCap + 1, grid), { block: grid, storedRead: true });
  });

  it("lays out a reference past the cap that has no stored read or whose stored read has fillers", () => {
    [null, undefined, stored(atCap + 1, { fillers: [""] })].forEach((grid) => assert.equal(readOf(atCap + 1, grid).block, LAID_OUT));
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

const FLAGGED = [
  `ANOVA.RM(${BLOCK},${BLOCK},${BLOCK},,1/0)`,
  `MANOVA(${BLOCK},${COLUMN},1/0)`,
  `MANOVA(${BLOCK},${BLOCK},1/0)`,
  `BOXM.TEST(${BLOCK},${COLUMN},1/0)`,
  `BOXM.TEST(${BLOCK},${BLOCK},1/0)`,
  `HOTELLING.TEST(${BLOCK},${BLOCK},1/0)`,
  `MAUCHLY.TEST(${BLOCK},1/0)`,
];
const SECOND_SHEET: SheetData = { name: "T", data: [[{ v: 1 }], [{ v: "=NA()" }], [{ v: "=1/0" }]] };

describe("the order of their checks on a block too large to lay out", () => {
  it("answers a flag's error before the block's shape or size, as a small block does", () => {
    assert.deepEqual(
      answersOf(FLAGGED),
      FLAGGED.map(() => DIV_ZERO_ERROR.code),
    );
    const small = FLAGGED.map((formula) => formula.replaceAll(BLOCK, "S!A1:B3").replaceAll(COLUMN, "S!A1:A3"));
    assert.deepEqual(
      answersOf(small),
      FLAGGED.map(() => DIV_ZERO_ERROR.code),
    );
  });

  it("answers the first of two error cells in reading order, before the flag", () => {
    const sheet: SheetData[] = [{ name: "S", data: [...ROWS, [{ v: 1 }, { v: "=1/0" }], [{ v: "=NA()" }, { v: 2 }]] }];
    assert.deepEqual(
      answersOf(FLAGGED, sheet),
      FLAGGED.map(() => DIV_ZERO_ERROR.code),
    );
    const flaggedNA = FLAGGED.map((formula) => formula.replace("1/0)", "NA())"));
    assert.deepEqual(
      answersOf(flaggedNA, sheet),
      FLAGGED.map(() => DIV_ZERO_ERROR.code),
    );
  });

  it("answers an error in the second argument after clean oversized data", () => {
    const formulas = [`MANOVA(${BLOCK},T!A1:A1048576)`, `BOXM.TEST(${BLOCK},T!A1:A1048576)`, `HOTELLING.TEST(${BLOCK},T!A1:XFD262144)`];
    assert.deepEqual(
      answersOf(formulas, [...SHEET, SECOND_SHEET]),
      formulas.map(() => NA_ERROR.code),
    );
  });
});

/** A context whose references are small and whose stored-cell reader must not be asked. */
function smallContext(name: string): FunctionContext {
  return {
    functionName: name,
    getCellValue: () => 0,
    getRangeValues: () => [],
    getRangeGrid: () => [
      [1, 2],
      [3, 5],
    ],
    getSparseRangeValues: (range) => assert.fail(`stored cells of ${range} read`),
    evaluateFormula: () => false,
  };
}

describe("a reference within the cap", () => {
  const calls: readonly (readonly [string, string[]])[] = [
    ["ANOVA.RM", ["A1:A2", "B1:B2", "C1:C2"]],
    ["MANOVA", ["A1:B2", "C1:C2"]],
    ["BOXM.TEST", ["A1:B2", "C1:C2"]],
    ["HOTELLING.TEST", ["A1:B2", "C1:D2"]],
    ["MAUCHLY.TEST", ["A1:B2"]],
  ];
  calls.forEach(([name, args]) => {
    it(`${name} lays it out without reading its stored cells`, () => {
      assert.ok(functionRegistry.get(name)?.handler(args, smallContext(name)) !== undefined);
    });
  });
});
