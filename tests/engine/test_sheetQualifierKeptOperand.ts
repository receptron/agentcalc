// A sheet qualifier written bare names a sheet, also where the sheet is named like a function (`DSUM!A2`,
// `LAMBDA!A1`): a calculated operand reading it is kept and written as its value as for any other sheet (#529).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { keepsOperand } from "../../src/engine/computedRangeReads.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";

const [HIGH, LOW] = [0.9, 0.1];

/** The answer of `formula` on sheet `sheetName` below A1:A4 holding 1 to 4, `name` answering `draws` in turn. */
function drawnOn(sheetName: string, formula: string, name: string, draws: readonly FormulaValue[]): { answer: CellValue[][]; draws: number } {
  const drawing = functionRegistry.get(name);
  assert.ok(drawing);
  const queue = [...draws];
  const drawn = { count: 0 };
  const scripted: FunctionDefinition = { ...drawing, handler: () => ((drawn.count += 1), queue.shift() ?? 0) };
  functionRegistry.register(scripted);
  try {
    const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }], [{ v: formula }]];
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: sheetName, data }]);
    return { answer: sheet?.data.slice(data.length - 1) ?? [], draws: drawn.count };
  } finally {
    functionRegistry.register(drawing);
  }
}

describe("keepsOperand reads a sheet qualifier as a sheet", () => {
  it("keeps an operand reading a sheet named like a Database or chart function, alone or in a 3-D span", () => {
    const kept = [
      "DSUM!A2",
      "IF(RAND()<0.5,1,DSUM!A2)",
      "SPARKLINE!A1",
      "'DSUM'!A2",
      "DSUM:Sheet2!A1",
      "Jan:DSUM!A1",
      "DSUM:'My Sheet'!A1",
      "DSUM:'It''s'!A1",
      "#REF!+1",
    ];
    kept.forEach((text) => assert.equal(keepsOperand(text), true, text));
  });
  it("still refuses a Database or chart function called, bound or handed as a callback", () => {
    const refused = ["DSUM(A1:B2,1,C1:C2)", "SPARKLINE(A1:A2)", "BYROW(A1:A2,SPARKLINE)", "LET(SUM,DSUM,SUM(A1))", "MAP(A1:A2,DSUM)", "(DSUM):Sheet2!A1"];
    refused.forEach((text) => assert.equal(keepsOperand(text), false, text));
  });
});

describe("an operand on a sheet named like a function is read once", () => {
  ["DSUM", "SPARKLINE"].forEach((sheet) => {
    it(`INDEX's drawn area beside ${sheet}!A2 is drawn once`, () => {
      const formula = `=INDEX((A1:A2,A3:A4),{1,2},1,IF(RAND()<0.5,1,${sheet}!A2))`;
      assert.deepEqual(drawnOn(sheet, formula, "RAND", [HIGH, LOW]), { answer: [[3, 4]], draws: 1 });
      assert.deepEqual(drawnOn(sheet, formula, "RAND", [LOW, HIGH]), { answer: [[1, 2]], draws: 1 });
    });
  });
  it("a sheet the workbook lacks keeps its #REF! without a draw", () => {
    const formula = "=INDEX((A1:A2,A3:A4),{1,2},1,IF(RAND()<0.5,1,DSUM!A2))";
    assert.deepEqual(drawnOn("S", formula, "RAND", [HIGH, LOW]), { answer: [["#REF!", "#REF!"]], draws: 0 });
  });
  it("a cell on a sheet named LAMBDA is no callback beside a one-cell draw", () => {
    const formula = "=ROMAN(LAMBDA!A4*125-1,RANDARRAY(1,1))";
    assert.deepEqual(drawnOn("LAMBDA", formula, "RANDARRAY", [[[2]], [[0]]]), { answer: [["XDIX"]], draws: 1 });
  });
});
