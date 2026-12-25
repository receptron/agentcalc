// CURVEFIT's start values, SURVREG, MIXEDLM, PARTIAL.CORREL, DUMMIES and PADJUST keep a reference too large to lay out
// as its stored cells instead of laying it out, which threw: each answered #ERROR! on S!A1:XFD262144. Each check before
// the numbers keeps its answer (flags, lengths, error cells, shapes); where the numbers would be read as a table the
// answer is #NUM!, the layout cap (#450).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gridReadUnlessOversized, isGridRead } from "../../src/engine/functions/linest.ts";
import { invalidRefError } from "../../src/engine/formulaError.ts";
import type { FunctionContext } from "../../src/engine/registry.ts";
import { CALC_ERROR, DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, SourceCell, StoredCellValue } from "../../src/engine/types.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

const HUGE = "S!A1:XFD262144";
const EMPTY_SHEET: SheetData = { name: "S", data: [] };
// The fewest rows of a sheet's full width that are too large to lay out.
const TALL = 8193;
const BLOCK = `T!A1:XFD${TALL}`;
const FIRST = `T!A1:A${TALL}`;
const SECOND = `T!B1:B${TALL}`;

type Placed = readonly [number, number, StoredCellValue];

const answerOn = (sheets: SheetData[], formula: string): CellValue => valuesOn(sheets, [formula])[0] ?? "";
const onEmpty = (formula: string): CellValue => answerOn([EMPTY_SHEET], formula.replaceAll("@", HUGE));

/** Sheet T: 1, 2, 3, … down column A and 1, 0, 1, … down column B over `TALL` rows, then `extra` cells. */
function tallSheet(extra: readonly Placed[] = []): SheetData {
  const cells: Placed[] = Array.from({ length: TALL }, (_, row): Placed[] => [
    [row, 0, row + 1],
    [row, 1, (row + 1) % 2],
  ]).flat();
  const data: SourceCell[][] = Array.from({ length: TALL }, () => []);
  [...cells, ...extra].forEach(([row, column, value]) => {
    const line = data[row] ?? [];
    line[column] = value;
  });
  return { name: "T", data: data.map((line) => Array.from({ length: line.length }, (_, column) => line[column] ?? null)) };
}

const onTall = (formula: string, extra: readonly Placed[] = []): CellValue => answerOn([tallSheet(extra)], formula);

describe("the remaining readers on a reference too large to lay out, on an empty sheet (#450)", () => {
  it("answers each reader's check before its numbers", () => {
    const expected: [string, string][] = [
      ['=CURVEFIT({1;2;3},{1;2;3},"exp",@)', VALUE_ERROR.code],
      ["=SURVREG({1;2;3},{1;0;1},@)", NA_ERROR.code],
      ["=SURVREG(@,{1;0;1},{1;2;3})", NA_ERROR.code],
      ["=SURVREG({1;2;3},@,{1;2;3})", NA_ERROR.code],
      ["=MIXEDLM({1;2;3},@,{1;1;2})", NA_ERROR.code],
      ["=MIXEDLM(@,{1;2;3},{1;1;2})", VALUE_ERROR.code],
      ["=MIXEDLM({1;2;3},{1;2;3},@)", VALUE_ERROR.code],
      ["=MIXEDLM.RANDOM({1;2;3},@,{1;1;2})", NA_ERROR.code],
      ["=MIXEDLM({1;2;3},{1;2;3},{1;1;2},@)", NA_ERROR.code],
      ["=PARTIAL.CORREL(@,{1;2;3},{1;2;4})", NA_ERROR.code],
      ["=PARTIAL.CORREL({1;2;3},@,{1;2;4})", NA_ERROR.code],
      ["=PARTIAL.CORREL({1;2;3},{1;2;4},@)", NA_ERROR.code],
      ["=DUMMIES(@)", VALUE_ERROR.code],
      ["=PADJUST(@)", CALC_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onEmpty(formula), answer, formula));
  });

  it("keeps the flags and words read before the reference", () => {
    const expected: [string, string][] = [
      ["=DUMMIES(@,1/0)", DIV_ZERO_ERROR.code],
      ['=PADJUST(@,"nope")', VALUE_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onEmpty(formula), answer, formula));
  });
});

describe("the remaining readers on a reference too large to lay out, as tall as their other arguments (#450)", () => {
  it("answers the layout cap once every length matches and no cell holds an error", () => {
    const expected: [string, string][] = [
      [`=SURVREG(${FIRST},${SECOND},${BLOCK})`, NUM_ERROR.code],
      [`=MIXEDLM(${FIRST},${BLOCK},${SECOND})`, NUM_ERROR.code],
      [`=MIXEDLM.RANDOM(${FIRST},${SECOND},${SECOND},${BLOCK})`, NUM_ERROR.code],
      [`=PARTIAL.CORREL(${FIRST},${SECOND},${BLOCK})`, NUM_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onTall(formula), answer, formula));
  });

  it("answers the first error cell ahead of the cap, in the reader's argument order", () => {
    const inBlock: Placed[] = [[5, 3, "=1/0"]];
    const expected: [string, string][] = [
      [`=CURVEFIT({1;2;3},{1;2;3},"exp",${BLOCK})`, DIV_ZERO_ERROR.code],
      [`=SURVREG(${FIRST},${SECOND},${BLOCK})`, DIV_ZERO_ERROR.code],
      [`=MIXEDLM(${FIRST},${BLOCK},${SECOND})`, DIV_ZERO_ERROR.code],
      [`=PARTIAL.CORREL(${FIRST},${SECOND},${BLOCK})`, DIV_ZERO_ERROR.code],
      [`=DUMMIES(${BLOCK})`, VALUE_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onTall(formula, inBlock), answer, formula));
    assert.deepEqual(onTall(`=SURVREG(${FIRST},${SECOND},${BLOCK})`, [...inBlock, [7, 0, "=NA()"]]), NA_ERROR.code, "durations first");
  });

  it("answers MIXEDLM's reml before the cap", () => {
    assert.deepEqual(onTall(`=MIXEDLM(${FIRST},${BLOCK},${SECOND},,"bad")`), VALUE_ERROR.code);
  });

  it("answers PADJUST's p-value checks over the stored cells, then the cap (#NUM! either way for one above 1)", () => {
    const pValues = (value: StoredCellValue): Placed[] => [
      [0, 0, 0.5],
      [9, 20, value],
    ];
    const padjust = (value: StoredCellValue): CellValue => answerOn([{ name: "S", data: [] }, tallOnly(pValues(value))], `=PADJUST(${BLOCK})`);
    assert.deepEqual(padjust(0.25), NUM_ERROR.code);
    assert.deepEqual(padjust(2), NUM_ERROR.code);
    assert.deepEqual(padjust("text"), VALUE_ERROR.code);
    assert.deepEqual(padjust("=1/0"), DIV_ZERO_ERROR.code);
  });
});

/** Sheet T holding only `cells`. */
function tallOnly(cells: readonly Placed[]): SheetData {
  const data: SourceCell[][] = Array.from({ length: Math.max(...cells.map(([row]) => row + 1)) }, () => []);
  cells.forEach(([row, column, value]) => {
    const line = data[row] ?? [];
    line[column] = value;
  });
  return { name: "T", data: data.map((line) => Array.from({ length: line.length }, (_, column) => line[column] ?? null)) };
}

describe("gridReadUnlessOversized beside a missing sheet (#450)", () => {
  const MISSING = "Missing!A1:XFD262144";
  const PRESENT = "S!A1:XFD262144";

  /** A context with sheet S only, recording each range read; a range on another sheet fails as a missing sheet does. */
  function stubContext(): { context: FunctionContext; reads: string[] } {
    const reads: string[] = [];
    const context: FunctionContext = {
      functionName: "TEST",
      sheetNames: ["S"],
      getCellValue: () => 0,
      getRangeValues: () => [],
      getRangeGrid: (range) => {
        reads.push(range);
        throw invalidRefError(range);
      },
      evaluateFormula: () => REF_ERROR,
    };
    return { context, reads };
  }

  it("reads a reference to a missing sheet as before, so that its own error answers", () => {
    const { context, reads } = stubContext();
    const read = gridReadUnlessOversized(MISSING, context);
    assert.ok(isGridRead(read));
    assert.deepEqual(read.grid, [[REF_ERROR]]);
    assert.deepEqual(reads, [MISSING]);
  });

  it("keeps a reference to a present sheet as its size, without reading it", () => {
    const { context, reads } = stubContext();
    assert.deepEqual(gridReadUnlessOversized(PRESENT, context), { rows: 262144, columns: 16384 });
    assert.deepEqual(reads, []);
  });
});
