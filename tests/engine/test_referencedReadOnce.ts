/** A function reading an argument as a reference (ISREF, SHEET, SHEETS, CELL, FORMULATEXT, PHONETIC, AGGREGATE)
 *  calculates each part of it once: a choice's condition, a LET it cannot inline, and an error it answered. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

const COLUMN = [1, 2, 3, 4];
const DRAW = "K()";
const CELL_ROW = /^A([1-4])$/;

/** One call of `name` over `args`, `K()` answering `draws` in turn: its answer and every text it calculated. */
function callOf(name: string, args: string[], draws: readonly FormulaValue[]): { answer: unknown; reads: string[] } {
  const reads: string[] = [];
  const drawsSoFar = { count: 0 };
  const evaluate = (formula: string): FormulaValue => {
    reads.push(formula);
    if (formula.startsWith('"')) return formula.slice(1, -1);
    const cell = CELL_ROW.exec(formula);
    if (cell !== null) return COLUMN[Number(cell[1]) - 1] ?? 0;
    if (!formula.includes(DRAW)) return Number(formula);
    drawsSoFar.count += 1;
    const drawn = draws[drawsSoFar.count - 1] ?? 0;
    return formula === DRAW ? drawn : Number(drawn) < 1;
  };
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 0,
    getRangeValues: rangeOf,
    getRangeValuesKeepingBlanks: rangeOf,
    getRangeGrid: (range) => rangeOf(range).map((value) => [value]),
    evaluateFormula: (formula) => {
      const value = evaluate(formula);
      return Array.isArray(value) ? 0 : value;
    },
    evaluateValue: evaluate,
  };
  return { answer: functionRegistry.get(name)?.handler(args, context), reads };
}

/** A range's values: one of A1:A4's cells, or the whole column. */
const rangeOf = (range: string): number[] => {
  const cell = CELL_ROW.exec(range.trim());
  return cell === null ? COLUMN : [COLUMN[Number(cell[1]) - 1] ?? 0];
};

const draws = (reads: readonly string[]): number => reads.filter((text) => text.includes(DRAW)).length;

describe("a choice's condition is calculated once", () => {
  ["ISREF", "SHEET", "SHEETS", "FORMULATEXT", "PHONETIC"].forEach((name) => {
    it(`${name}(IF(K()<1,1,2)) draws once`, () => assert.equal(draws(callOf(name, ["IF(K()<1,1,2)"], [0, 5]).reads), 1));
  });

  it("CELL draws once for its reference", () => assert.equal(draws(callOf("CELL", ['"address"', "IF(K()<1,1,2)"], [0, 5]).reads), 1));

  it("AGGREGATE's computed k is drawn once and answers from that draw", () => {
    const { answer, reads } = callOf("AGGREGATE", ["14", "4", "A1:A4", "IF(K()<1,1,2)"], [0, 5]);
    assert.deepEqual([answer, draws(reads)], [4, 1]);
  });
});

describe("a LET is calculated once", () => {
  it("ISREF(LET(x,{1,2},2)) calculates the LET once", () => {
    const { answer, reads } = callOf("ISREF", ["LET(x,{1,2},2)"], []);
    assert.deepEqual([answer, reads.filter((text) => text.startsWith("LET")).length], [false, 1]);
  });
});

describe("an error the calculation answered is the value read", () => {
  it("AGGREGATE answers the error its one draw of k answered", () => {
    const { answer, reads } = callOf("AGGREGATE", ["14", "4", "A1:A4", DRAW], [spreadsheetError("#DIV/0!"), 2]);
    assert.deepEqual([answer, draws(reads)], [spreadsheetError("#DIV/0!"), 1]);
  });

  it("AGGREGATE still reads k as before when its calculation throws", () => {
    const context: FunctionContext = {
      functionName: "AGGREGATE",
      getCellValue: () => 0,
      getRangeValues: () => COLUMN,
      getRangeGrid: () => COLUMN.map((value) => [value]),
      evaluateFormula: (formula) => (formula === DRAW ? thrown() : Number(formula)),
      evaluateValue: (formula) => (formula === DRAW ? thrown() : Number(formula)),
    };
    assert.throws(() => functionRegistry.get("AGGREGATE")?.handler(["14", "4", "A1:A4", DRAW], context));
  });
});

function thrown(): never {
  throw new Error("calculation failed");
}

describe("AGGREGATE reads its fourth argument again as it was decided", () => {
  it("takes k from the reference a choice reached, drawing once", () => {
    const { answer, reads } = callOf("AGGREGATE", ["14", "4", "A1:A4", "IF(K()<1,A1,A2)"], [0, 5]);
    assert.deepEqual([answer, draws(reads)], [4, 1]);
  });

  it("sums the reference a choice reached as a further range, drawing once", () => {
    const { answer, reads } = callOf("AGGREGATE", ["9", "4", "A1:A4", "IF(K()<1,A1,A2)"], [0, 5]);
    assert.deepEqual([answer, draws(reads)], [1 + 2 + 3 + 4 + 1, 1]);
  });
});

describe("a reference a choice reached that fails", () => {
  it("is read again without choosing again", () => {
    const { reads } = callOf("AGGREGATE", ["14", "4", "A1:A4", "IF(K()<1,OFFSET(A1,-1,0),1)"], [0, 5, 5]);
    assert.equal(draws(reads), 1);
  });
});

describe("an error code written as the argument", () => {
  ["#N/A", "IF(TRUE,#REF!,1)"].forEach((written) => {
    it(`${written} is not calculated`, () => {
      const { reads } = callOf("ISREF", [written], []);
      assert.deepEqual(
        reads.filter((text) => text.startsWith("#")),
        [],
      );
    });
  });
});
