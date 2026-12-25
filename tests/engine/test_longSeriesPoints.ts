// A series argument that references a line longer than any fit runs over is read from its stored cells instead of
// being laid out place by place: the same points, so the same answers, in work that follows the cells kept (#450).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { MAX_POINTS, storedSeriesPoints } from "../../src/engine/functions/arima-args-math.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import type { CellValue, SourceCell, StoredCellValue } from "../../src/engine/types.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

const COLUMN = "S!A1:A1048576";
const LONG = MAX_POINTS + 1;

type Placed = readonly [number, StoredCellValue];

/** Sheet S holding `cells` down column A. */
function columnSheet(cells: readonly Placed[]): SheetData {
  const data: SourceCell[][] = Array.from({ length: Math.max(0, ...cells.map(([row]) => row + 1)) }, () => [null]);
  cells.forEach(([row, value]) => {
    data[row] = [value];
  });
  return { name: "S", data };
}

const answer = (cells: readonly Placed[], formula: string): CellValue => valuesOn([columnSheet(cells)], [formula])[0] ?? "";

describe("storedSeriesPoints", () => {
  it("places each kept cell's point and leaves every other place missing", () => {
    assert.deepEqual(storedSeriesPoints({ size: 5, places: [1, 3], values: [2, "4"] }), [null, 2, null, 4, null]);
    assert.deepEqual(storedSeriesPoints({ size: 3, places: [], values: [] }), [null, null, null]);
    assert.deepEqual(storedSeriesPoints({ size: 0, places: [], values: [] }), []);
  });

  it("reads a kept blank, empty text and #N/A as missing", () => {
    assert.deepEqual(storedSeriesPoints({ size: 4, places: [0, 1, 2, 3], values: ["", NA_ERROR, 1, ""] }), [null, null, 1, null]);
  });

  it("answers the first error that is not #N/A, ahead of text", () => {
    assert.deepEqual(storedSeriesPoints({ size: 9, places: [1, 4, 7], values: ["x", DIV_ZERO_ERROR, REF_ERROR] }), DIV_ZERO_ERROR);
    assert.deepEqual(storedSeriesPoints({ size: 9, places: [1, 4], values: [NA_ERROR, "x"] }), VALUE_ERROR);
  });
});

describe("a series past the longest fit, read from its stored cells", () => {
  /** A context whose sheet is one column of `size` places holding `cells`, and whose laid-out read fails. */
  function sparseOnly(size: number, cells: SparseGrid["values"], places: number[]): FunctionContext {
    const grid: SparseGrid = { size, columns: 1, places, values: cells };
    return {
      functionName: "TEST",
      sheetNames: ["S"],
      getCellValue: () => 0,
      getRangeValues: () => [],
      getRangeGrid: () => {
        throw new Error("laid out");
      },
      getSparseRangeValues: () => grid,
      evaluateFormula: () => 0,
    };
  }
  const call = (name: string, context: FunctionContext): unknown => functionRegistry.get(name)?.handler([COLUMN], context);

  it("answers each reader without laying the line out", () => {
    const context = sparseOnly(LONG, [1, 2], [0, 1]);
    assert.deepEqual(call("CROSTON", context), VALUE_ERROR);
    assert.deepEqual(call("MANNKENDALL.TEST", context), NUM_ERROR);
    assert.deepEqual(call("STATESPACE.LEVEL", context), NUM_ERROR);
  });

  it("answers a kept error cell and text as the laid-out read does", () => {
    assert.deepEqual(call("MANNKENDALL.TEST", sparseOnly(LONG, [1, DIV_ZERO_ERROR], [0, 9])), DIV_ZERO_ERROR);
    assert.deepEqual(call("CROSTON", sparseOnly(LONG, [1, "x"], [0, 9])), VALUE_ERROR);
  });

  it("lays out a line no longer than the longest fit", () => {
    assert.throws(() => call("CROSTON", sparseOnly(MAX_POINTS, [1], [0])), /laid out/);
  });
});

describe("a whole column as a series (#450)", () => {
  it("answers each consumer's own refusal", () => {
    const cells: Placed[] = [
      [0, 1],
      [1, 2],
    ];
    const expected: [string, string][] = [
      [`=CROSTON(${COLUMN})`, VALUE_ERROR.code],
      [`=ETS(${COLUMN},"ANN")`, VALUE_ERROR.code],
      [`=MANNKENDALL.TEST(${COLUMN})`, NUM_ERROR.code],
      [`=STATESPACE.LEVEL(${COLUMN})`, NUM_ERROR.code],
      [`=ARIMA(${COLUMN},{1,0,0})`, NUM_ERROR.code],
      [`=ARIMA(${COLUMN},{1,0})`, VALUE_ERROR.code],
      [`=ARIMA.FILTER(${COLUMN},{1,0,0},{0.5})`, NUM_ERROR.code],
    ];
    expected.forEach(([formula, code]) => assert.deepEqual(answer(cells, formula), code, formula));
  });

  it("answers a stored error or text first", () => {
    assert.deepEqual(answer([[50_000, "=1/0"]], `=MANNKENDALL.TEST(${COLUMN})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answer([[50_000, "=1/0"]], `=ARIMA(${COLUMN},{1,0,0})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answer([[3, "x"]], `=CROSTON(${COLUMN})`), VALUE_ERROR.code);
    assert.deepEqual(answer([[3, "=NA()"]], `=ARIMA(${COLUMN},{1,0,0})`), NUM_ERROR.code);
  });

  it("reads a row of the sheet's width the same way", () => {
    const row: SheetData = { name: "S", data: [[1, 2]] };
    assert.deepEqual(valuesOn([row], ["=MANNKENDALL.TEST(S!A1:XFD1)"]), [NUM_ERROR.code]);
    assert.deepEqual(valuesOn([{ name: "S", data: [[1]] }], ["=MANNKENDALL.TEST(S!A1:XFD1)"]), [NUM_ERROR.code]);
  });
});
