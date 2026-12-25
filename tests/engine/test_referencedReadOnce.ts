/** A function reading an argument as a reference (ISREF, SHEET, SHEETS, CELL, FORMULATEXT, PHONETIC, AGGREGATE)
 *  calculates each part of it once: a choice's condition, a LET it cannot inline, and an error it answered, except
 *  where a choice's shape or value is not settled by its decision and the choice is calculated again as written. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";
import { answerBeside, spilledBeside, valueBelow } from "./formulaAnswers.ts";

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
    if (formula.startsWith("{")) return [constantRow(formula)];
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

/** The numbers of a one-row array constant (`{1,2}`). */
const constantRow = (text: string): number[] => text.trim().slice(1, -1).split(",").map(Number);

/** A range's values: an array constant's, one of A1:A4's cells, or the whole column. */
const rangeOf = (range: string): number[] => {
  if (range.trim().startsWith("{")) return constantRow(range);
  const cell = CELL_ROW.exec(range.trim());
  return cell === null ? COLUMN : [COLUMN[Number(cell[1]) - 1] ?? 0];
};

const draws = (reads: readonly string[]): number => reads.filter((text) => text.includes(DRAW)).length;

describe("a choice's condition is calculated once", () => {
  ["ISREF", "SHEET", "SHEETS", "FORMULATEXT", "PHONETIC"].forEach((name) => {
    it(`${name}(IF(K()<1,1,2)) draws once`, () => assert.equal(draws(callOf(name, ["IF(K()<1,1,2)"], [0, 5]).reads), 1));
  });

  it("reads the operand a choice reached at most once, after the one draw", () => {
    ["ISREF", "SHEET", "FORMULATEXT"].forEach((name) => {
      const { reads } = callOf(name, ["IF(K()<1,7,8)"], [0, 5]);
      assert.equal(draws(reads), 1, name);
      assert.ok(reads.filter((text) => text === "7").length <= 1, `${name}: ${reads.join(" | ")}`);
    });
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

  it("AGGREGATE still reads k as before when its calculation throws, and what that reading throws escapes", () => {
    const throws = { count: 0 };
    const evaluate = (formula: string): number => (formula === DRAW ? thrown(throws) : Number(formula));
    const context: FunctionContext = {
      functionName: "AGGREGATE",
      getCellValue: () => 0,
      getRangeValues: () => COLUMN,
      getRangeGrid: () => COLUMN.map((value) => [value]),
      evaluateFormula: evaluate,
      evaluateValue: evaluate,
    };
    assert.throws(() => functionRegistry.get("AGGREGATE")?.handler(["14", "4", "A1:A4", DRAW], context), /calculation 2 failed/);
  });
});

describe("AGGREGATE's k read again after a throw", () => {
  it("is k, not read a third time", () => {
    const answersInTurn: (() => FormulaValue)[] = [() => thrown({ count: 0 }), () => spreadsheetError("#DIV/0!"), () => 2];
    const reads = { count: 0 };
    const evaluate = (formula: string): FormulaValue => {
      if (formula !== DRAW) return Number(formula);
      reads.count += 1;
      return (answersInTurn[reads.count - 1] ?? (() => 0))();
    };
    const context: FunctionContext = {
      functionName: "AGGREGATE",
      getCellValue: () => 0,
      getRangeValues: () => COLUMN,
      getRangeGrid: () => COLUMN.map((value) => [value]),
      evaluateFormula: (formula) => {
        const value = evaluate(formula);
        return Array.isArray(value) ? 0 : value;
      },
      evaluateValue: evaluate,
    };
    const answer = functionRegistry.get("AGGREGATE")?.handler(["14", "4", "A1:A4", DRAW], context);
    assert.deepEqual([answer, reads.count], [spreadsheetError("#DIV/0!"), 2]);
  });
});

function thrown(throws: { count: number }): never {
  throws.count += 1;
  throw new Error(`calculation ${throws.count} failed`);
}

describe("AGGREGATE reads its fourth argument again as it was decided", () => {
  it("draws k once when a LET in a later condition or case is not reached", () => {
    ["IFS(K()<1,1,LET(x,TRUE,x),2)", "SWITCH(K(),0,1,LET(x,5,x),2)"].forEach((k) => {
      const { answer, reads } = callOf("AGGREGATE", ["14", "4", "A1:A4", k], [0, 5]);
      assert.deepEqual([answer, draws(reads)], [4, 1], k);
    });
  });

  it("takes k from the reference a choice reached, drawing once", () => {
    const { answer, reads } = callOf("AGGREGATE", ["14", "4", "A1:A4", "IF(K()<1,A1,A2)"], [0, 5]);
    assert.deepEqual([answer, draws(reads)], [4, 1]);
  });

  // A reached reference or a catcher's union is filtered differently from the call that reached it, so functions 1-13
  // calculate the fourth argument as written, drawing its condition again as on main.
  it("leaves functions 1 to 13 their fourth argument as written", () => {
    const { answer, reads } = callOf("AGGREGATE", ["9", "4", "A1:A4", "IF(K()<1,A1,A2)"], [0, 0]);
    assert.deepEqual([answer, draws(reads)], [1 + 2 + 3 + 4 + 1, 2]);
  });
});

// A1 = 1, A2 = SUBTOTAL over A1, A3 = 3, then a blank, TRUE, text and an error.
const MIXED_COLUMN = [1, "=SUBTOTAL(9,A1)", 3, "", true, "text", "=1/0"];

describe("AGGREGATE's functions 1 to 13 read a reference the same in either place", () => {
  [
    ["9,0", "A1", "IF(TRUE,A2,0)", 1],
    ["9,0", "A1", "IF(RAND()<2,A2,0)", 1],
    ["2,6", "A1", "IF(RAND()<2,A4:A7,0)", 1],
    ["9,4", "A1", "IFERROR(NA(),(A1,A3))", "#VALUE!"],
    ["9,4", "A1", "IFNA(NA(),(A1,A3))", "#VALUE!"],
  ].forEach(([leading, first, second, expected]) => {
    it(`AGGREGATE(${String(leading)},…) over ${String(first)} and ${String(second)} is ${JSON.stringify(expected)} in both orders`, () => {
      assert.deepEqual(
        valueBelow(
          MIXED_COLUMN.map((value) => [value]),
          `=AGGREGATE(${String(leading)},${String(first)},${String(second)})`,
        ),
        expected,
      );
      assert.deepEqual(
        valueBelow(
          MIXED_COLUMN.map((value) => [value]),
          `=AGGREGATE(${String(leading)},${String(second)},${String(first)})`,
        ),
        expected,
      );
    });
  });
});

describe("a reference a choice reached that fails", () => {
  it("is read again without choosing again", () => {
    const { reads } = callOf("AGGREGATE", ["14", "4", "A1:A4", "IF(K()<1,OFFSET(A1,-1,0),1)"], [0, 5, 5]);
    assert.deepEqual([draws(reads), reads.includes("OFFSET(A1,-1,0)")], [1, true]);
  });
});

describe("AGGREGATE's functions 1 to 13 with a fourth argument the calculation answers", () => {
  it("decides whether to refuse it from the one reading already made", () => {
    const { reads } = callOf("AGGREGATE", ["9", "4", "A1:A4", "1/0"], []);
    assert.equal(reads.filter((text) => text === "1/0").length, 1);
  });

  [
    ["=AGGREGATE(9,6,A1:A4,1/0)", 10],
    ["=AGGREGATE(9,4,A1:A4,1/0)", "#DIV/0!"],
    ["=AGGREGATE(9,6,A1:A4,NA())", 10],
    ["=AGGREGATE(9,4,A1:A4,NA())", "#N/A"],
    ["=AGGREGATE(9,4,A1:A4,SUM(A1:A2))", 13],
    ["=AGGREGATE(9,4,A1:A4,IF(TRUE,2,3))", 12],
    ["=AGGREGATE(9,4,A1:A4,IF(TRUE,{1,2},{3,4}))", 13],
    ["=AGGREGATE(1,4,A1,EXPAND(A1,3,1,))", 1],
    ['=AGGREGATE(9,4,A1,IF(TRUE,{"x"},0))', 1],
    ["=AGGREGATE(9,4,A1,HSTACK(-5E-324,1))", 2],
  ].forEach(([formula, expected]) => {
    it(`${String(formula)} is ${JSON.stringify(expected)}, as the same value written there`, () =>
      assert.deepEqual(answerBeside(COLUMN, String(formula)), expected));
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

// A LET is inlined only to tell whether it reaches a reference or error code; its value is the LET calculated as
// written, by LET's own binding rules, wherever that inlining would choose otherwise. A choice whose decision evaluated
// a LET, LAMBDA or range operator is read the same way: what it reaches tells the kind, and its value is the choice
// calculated as written.
const COLUMN_ROWS = [[1], [2], [3], [4]];

describe("a LET's inlined calculation only tells what kind of argument it is", () => {
  const column = COLUMN_ROWS;
  [
    ["LET(x,,IF(ISBLANK(x),1,2))", 4, "#N/A"],
    ["LET(x,,1+x)", 4, "#N/A"],
    ["LET(x,LET(y,1,),x)", "#ERROR!", "#ERROR!"],
    ["LET(x,IF(TRUE,(A1,A2),1),SUM(x))", 2, "#N/A"],
    ['LET(x,"1",SUM(x))', "#NUM!", "#N/A"],
    ['LET(x,"S",SUM(1,x))', 4, "#N/A"],
    ["LET(x,IF(TRUE,LAMBDA(y,y+1),LAMBDA(y,y)),1+x)", "#CALC!", "#CALC!"],
    ["IF(TRUE,LET(x,A3,x))", 2, 1],
    ['LET(x,"1",IFERROR(SUM(1,x),2))', 4, "#N/A"],
    ['LET(x,"S",IFNA(SUM(x),2))', "#NUM!", "#N/A"],
    ['IF(TRUE,LET(x,"S",IFNA(SUM(x),2)))', "#NUM!", "#N/A"],
    ['LET(x,"S",OFFSET(A1,SUM(x),0))', 4, "#VALUE!"],
    ['LET(x,"S",INDEX(A1:A4,1+SUM(x)))', 4, "#VALUE!"],
    ["LET(x,1,OFFSET(A1,x,0))", 3, 1],
    ['IF(TRUE,LET(x,"1",IF(SUM(x),A2,A1)),RAND())', 4, 1],
    ['IF(TRUE,LET(x,"1",IF(SUM(x),A5,A1)),RAND())', 4, 1],
    ['CHOOSE(1,LET(x,"1",IF(SUM(x),A2,A1)),RAND())', 4, 1],
    ['LET(x,"1",IF(SUM(x),#DIV/0!,NA()))', "#N/A", "#DIV/0!"],
    ['LET(x,"1",IF(SUM(x),#DIV/0!,A5))', "#REF!", "#DIV/0!"],
    ['IFERROR(LET(x,"1",IF(SUM(x),A2,NA())),A5+0)', 3, "#N/A"],
    ['IFNA(LET(x,"1",IF(SUM(x),A2,NA())),A5+0)', 3, "#N/A"],
    ['IF(LET(x,"1",IF(SUM(x),A2,NA())),2,1)', 3, "#N/A"],
    ['CHOOSE(LET(x,"1",IF(SUM(x),A2,NA())),1,2)', 3, "#N/A"],
    ['SWITCH(LET(x,"1",IF(SUM(x),A2,NA())),2,2,1)', 3, "#N/A"],
    ["CHOOSE(LET(x,1,x),A2,A1)", 3, 1],
    ["IFERROR(A1:INDEX(A1:A4,2),3)", 4, "#N/A"],
    ["IFERROR(A1:INDEX(A1:A4,2),A5+0)", 4, "#N/A"],
    ["IFNA(A1:INDEX(A1:A4,2),3)", 4, "#N/A"],
    ["CHOOSE(A1:INDEX(A1:A4,2),1,2)", 4, "#N/A"],
    ["CHOOSE(LET(x,1,x),A5,A1)", "#REF!", 1],
    ["IF(LET(x,TRUE,x),A2:A3,A1)", "#VALUE!", 1],
    ['IFERROR(LET(x,"1",IF(SUM(x),A2,NA())),A5)', "#REF!", 1],
  ].forEach(([k, aggregated, sheet]) => {
    it(`AGGREGATE(14,4,A1:A4,${String(k)}) is ${JSON.stringify(aggregated)} and SHEET of it ${JSON.stringify(sheet)}`, () => {
      assert.deepEqual(valueBelow(column, `=AGGREGATE(14,4,A1:A4,${String(k)})`), aggregated);
      assert.deepEqual(valueBelow(column, `=SHEET(${String(k)})`), sheet);
    });
  });
});

describe("a choice or picker read for k and for the argument's identity", () => {
  const column = COLUMN_ROWS;
  it("keeps the shape a choice lifted over array branches answers, and a spill reference's reading", () => {
    assert.deepEqual(spilledBeside("=AGGREGATE(14,4,A1:A4,IF(IFERROR(FILTER(A1,A1>5),1),{1;2},{2,3}))", column), [
      [4, 4],
      [3, 3],
    ]);
    assert.deepEqual(spilledBeside("=AGGREGATE(14,4,A1:A4,IFNA(A1#,{1,2}))", column), [["#VALUE!", "#VALUE!"]]);
    assert.deepEqual(spilledBeside("=SHEET(IFNA(A1#,{1,2}))", column), [["#N/A"]]);
  });

  it("keeps the shape and the cycle of an array call in a condition or case the decision does not reach", () => {
    ["IFS(TRUE,1,SEQUENCE(2),2)", "SWITCH(1,1,1,SEQUENCE(2),2)"].forEach((k) =>
      assert.deepEqual(spilledBeside(`=AGGREGATE(14,4,A1:A4,${k})`, column), [[4], [4]], k),
    );
    assert.deepEqual(valueBelow(column, "=AGGREGATE(14,4,A1:A4,IFS(TRUE,1,TAKE(A1:A5,1),2))"), "#REF!");
  });

  it("keeps the shape and the cycle of a LET the decision does not reach, unless it binds only literals", () => {
    ["IFS(TRUE,1,LET(x,A1:A2,x),2)", "SWITCH(1,1,1,LET(x,1,A1:A2),2)"].forEach((k) =>
      assert.deepEqual(spilledBeside(`=AGGREGATE(14,4,A1:A4,${k})`, column), [[4], [4]], k),
    );
    ["IFS(TRUE,1,LET(x,SUM(A5),x),2)", "SWITCH(1,1,1,LET(x,1,A5+0),2)"].forEach((k) =>
      assert.deepEqual(valueBelow(column, `=AGGREGATE(14,4,A1:A4,${k})`), "#REF!", k),
    );
  });

  it("reads each lifted call spelled alike, as a draw of its own", () => {
    const k = "IFS(IF(K()<1,TRUE,SEQUENCE(2)),1,IF(K()<1,TRUE,SEQUENCE(2)),2)";
    assert.ok(draws(callOf("AGGREGATE", ["14", "4", "A1:A4", k], [0, 5, 5]).reads) > 1);
  });

  it("reads a picked reference's value from the picking call, its source cells included", () => {
    ["TAKE(A1:A5,1)", "DROP(A1:A5,-4)", "IF(TRUE,XLOOKUP(1,A1:A2,A4:A5),1)"].forEach((k) =>
      assert.deepEqual(valueBelow(column, `=AGGREGATE(14,4,A1:A4,${k})`), "#REF!", k),
    );
    assert.deepEqual(valueBelow(column, "=AGGREGATE(14,4,A1:A4,TAKE(A1:A4,1))"), 4);
    assert.deepEqual(valueBelow(column, '=CELL("address",TAKE(A1:A4,-1))'), "$A$4");
  });

  it("keeps the reference a choice a LET decides reaches", () => {
    assert.deepEqual(valueBelow(column, "=ISREF(CHOOSE(LET(x,1,x),A2,A1))"), true);
    assert.deepEqual(valueBelow(column, '=CELL("address",CHOOSE(LET(x,1,x),A2,A1))'), "$A$2");
    assert.deepEqual(valueBelow(column, "=ROW(CHOOSE(LET(x,1,x),A5,A1))"), 5);
    assert.deepEqual(valueBelow(column, "=ROWS(IF(LET(x,TRUE,x),A2:A3,A1))"), 2);
  });
});
