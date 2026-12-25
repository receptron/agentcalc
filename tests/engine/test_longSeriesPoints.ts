// A series argument that references a line longer than its reader takes is checked over its stored cells instead of
// being laid out place by place: the same answers, in work that follows the cells kept (#450).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { MAX_POINTS } from "../../src/engine/functions/arima-args-math.ts";
import { MAX_TREND_POINTS } from "../../src/engine/functions/trend-tests.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import type { CellValue, SourceCell, StoredCellValue } from "../../src/engine/types.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

const COLUMN = "S!A1:A1048576";
const LONG = MAX_POINTS + 1;
const SHEET_WIDTH = 16384;
const LITERALS: ReadonlyMap<string, CellValue[][]> = new Map([
  ["{1,0,0}", [[1, 0, 0]]],
  ["{0.5,1}", [[0.5, 1]]],
]);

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

interface StubSheet {
  size: number;
  columns?: number;
  values?: SparseGrid["values"];
  places?: number[];
  fillers?: CellValue[];
}
/** A context whose sheet is a line of `size` places holding the cells given, and whose laid-out read fails. */
function sparseOnly(sheet: StubSheet): FunctionContext {
  const grid: SparseGrid = {
    size: sheet.size,
    columns: sheet.columns ?? 1,
    places: sheet.places ?? [0, 1],
    values: sheet.values ?? [1, 2],
    fillers: sheet.fillers,
  };
  return {
    functionName: "TEST",
    sheetNames: ["S"],
    getCellValue: () => 0,
    getRangeValues: () => [],
    getRangeGrid: (range) => {
      if (!LITERALS.has(range)) throw new Error("laid out");
      return LITERALS.get(range) ?? [[0]];
    },
    getSparseRangeValues: () => grid,
    evaluateFormula: () => 0,
  };
}
const call = (name: string, context: FunctionContext, rest: string[] = [], reference = COLUMN): unknown =>
  functionRegistry.get(name)?.handler([reference, ...rest], context);

describe("a series past its reader's longest, read from its stored cells", () => {
  it("answers each reader without laying the line out", () => {
    const context = sparseOnly({ size: LONG });
    assert.deepEqual(call("CROSTON", context), VALUE_ERROR);
    assert.deepEqual(call("MANNKENDALL.TEST", context), NUM_ERROR);
    assert.deepEqual(call("STATESPACE.LEVEL", context), NUM_ERROR);
    assert.deepEqual(call("MANNKENDALL.TEST", sparseOnly({ size: MAX_TREND_POINTS + 1 }), [], `S!A1:A${MAX_TREND_POINTS + 1}`), NUM_ERROR);
    assert.deepEqual(call("MANNKENDALL.TEST", sparseOnly({ size: SHEET_WIDTH, columns: SHEET_WIDTH }), [], "S!A1:XFD1"), NUM_ERROR);
  });

  it("builds nothing per place: a line longer than any array answers", () => {
    const endless = sparseOnly({ size: 2 ** 32 });
    assert.deepEqual(call("ARIMA", endless, ["{1,0,0}"]), NUM_ERROR);
    assert.deepEqual(call("ARIMA.FILTER", endless, ["{1,0,0}", "{0.5,1}"]), NUM_ERROR);
    assert.deepEqual(call("STATESPACE.LEVEL", endless), NUM_ERROR);
    assert.deepEqual(call("CROSTON", endless), VALUE_ERROR);
  });

  it("probes a block of rows and columns once, for its shape", () => {
    const probes: string[] = [];
    const context: FunctionContext = {
      ...sparseOnly({ size: 2 * LONG, columns: 2 }),
      getSparseRangeValues: (range) => {
        probes.push(range);
        return { size: 2 * LONG, columns: 2, places: [0], values: [1] };
      },
    };
    assert.deepEqual(call("CROSTON", context, [], `S!A1:B${LONG}`), VALUE_ERROR);
    assert.deepEqual(probes, [`S!A1:B${LONG}`]);
  });

  it("answers a kept error cell and text as the laid-out read does", () => {
    assert.deepEqual(call("MANNKENDALL.TEST", sparseOnly({ size: LONG, values: [1, DIV_ZERO_ERROR], places: [0, 9] })), DIV_ZERO_ERROR);
    assert.deepEqual(call("MANNKENDALL.TEST", sparseOnly({ size: LONG, values: [NA_ERROR, "x"], places: [0, 9] })), VALUE_ERROR);
    assert.deepEqual(call("MANNKENDALL.TEST", sparseOnly({ size: LONG, values: [NA_ERROR, ""], places: [0, 9] })), NUM_ERROR);
  });

  it("lays out a line no longer than its reader takes, one whose places are all kept, and a sheet with fillers", () => {
    assert.throws(() => call("CROSTON", sparseOnly({ size: MAX_POINTS })), /laid out/);
    assert.throws(() => call("MANNKENDALL.TEST", sparseOnly({ size: MAX_TREND_POINTS })), /laid out/);
    const everyPlace = Array.from({ length: LONG }, (_, place) => place);
    assert.throws(() => call("CROSTON", sparseOnly({ size: LONG, places: everyPlace, values: everyPlace.map(() => 1) })), /laid out/);
    assert.throws(() => call("CROSTON", sparseOnly({ size: LONG, fillers: [0] })), /laid out/);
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
      [`=ARIMA.AUTO(${COLUMN})`, VALUE_ERROR.code],
      [`=ETS.AUTO(${COLUMN})`, VALUE_ERROR.code],
      [`=HOLTWINTERS(${COLUMN})`, VALUE_ERROR.code],
      [`=THETA(${COLUMN})`, VALUE_ERROR.code],
      [`=STATESPACE.LEVEL(${COLUMN},1/0)`, DIV_ZERO_ERROR.code],
      [`=STATESPACE.LEVEL(${COLUMN},,"bad")`, VALUE_ERROR.code],
      [`=STATESPACE.LEVEL(${COLUMN},,,1/0)`, DIV_ZERO_ERROR.code],
      [`=ARIMA.FILTER(${COLUMN},{1,0,0},{0.5},,1/0)`, DIV_ZERO_ERROR.code],
      [`=ARIMA.FILTER(${COLUMN},{1,0,0},{0.5},,1,"bad")`, VALUE_ERROR.code],
      [`=ARIMA.FILTER(${COLUMN},{1,0,0},1/0)`, DIV_ZERO_ERROR.code],
      [`=ARIMA(${COLUMN},{1,0,0},1/0)`, DIV_ZERO_ERROR.code],
      [`=ARIMA(${COLUMN},{1,0,0},,"bad")`, VALUE_ERROR.code],
      [`=ARIMA(${COLUMN},{1,0,0},,,,,"bad")`, VALUE_ERROR.code],
      [`=ARIMA(${COLUMN},{1,0,0},,,,,,"bad")`, VALUE_ERROR.code],
      [`=MANNKENDALL.TEST(${COLUMN},"bad")`, NUM_ERROR.code],
    ];
    expected.forEach(([formula, code]) => assert.deepEqual(answer(cells, formula), code, formula));
  });

  it("answers a stored error or text first", () => {
    assert.deepEqual(answer([[50_000, "=1/0"]], `=MANNKENDALL.TEST(${COLUMN})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answer([[50_000, "=1/0"]], `=ARIMA(${COLUMN},{1,0,0})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answer([[3, "x"]], `=CROSTON(${COLUMN})`), VALUE_ERROR.code);
    assert.deepEqual(answer([[3, "x"]], `=MANNKENDALL.TEST(${COLUMN})`), VALUE_ERROR.code);
    assert.deepEqual(answer([[3, "=NA()"]], `=ARIMA(${COLUMN},{1,0,0})`), NUM_ERROR.code);
  });

  it("reads a row of the sheet's width the same way", () => {
    const row: SheetData = { name: "S", data: [[1, 2]] };
    assert.deepEqual(valuesOn([row], ["=MANNKENDALL.TEST(S!A1:XFD1)"]), [NUM_ERROR.code]);
    assert.deepEqual(valuesOn([{ name: "S", data: [[1]] }], ["=MANNKENDALL.TEST(S!A1:XFD1)"]), [NUM_ERROR.code]);
  });
});

describe("a long series' competing answers (#450)", () => {
  const SHORT_COLUMN = `S!A1:A${LONG}`;
  const firstFour = (third: string, fourth: string): Placed[] => [
    [0, "x"],
    [1, "=NA()"],
    [2, third],
    [3, fourth],
  ];

  it("answers the first error that is not #N/A, ahead of text", () => {
    assert.deepEqual(answer(firstFour("=1/0", "=SQRT(-1)"), `=MANNKENDALL.TEST(${COLUMN})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answer(firstFour("=SQRT(-1)", "=1/0"), `=MANNKENDALL.TEST(${COLUMN})`), NUM_ERROR.code);
  });

  it("checks ARIMA's exog against the series' places, ahead of its length", () => {
    const cells: Placed[] = [
      [0, 1],
      [1, 2],
    ];
    assert.deepEqual(answer(cells, `=ARIMA(${SHORT_COLUMN},{1,0,0},,,SEQUENCE(${LONG}))`), NUM_ERROR.code);
    assert.deepEqual(answer(cells, `=ARIMA(${SHORT_COLUMN},{1,0,0},,,{1;2})`), VALUE_ERROR.code);
    assert.deepEqual(answer(cells, `=ARIMA(${SHORT_COLUMN},{1,0,0},,,SEQUENCE(${LONG}),1/0)`), DIV_ZERO_ERROR.code);
  });
});
