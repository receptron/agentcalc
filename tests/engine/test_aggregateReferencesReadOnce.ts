/** AGGREGATE's reference form (functions 1–13) calculates a computed argument once: the value telling its kind, or
 *  dropping its errors, is handed on as written where reading that value is how the function reads the text. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { keepsReading, readsAsOneValue, writtenValue } from "../../src/engine/aggregateCalculated.ts";
import { functionRegistry, type FunctionContext, type FunctionDefinition } from "../../src/engine/registry.ts";
import { DIV_ZERO_ERROR, isSpreadsheetError, spreadsheetError, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { shownChart, valueBelow } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

const COLUMN = [1, 2, 3, 4];
const DRAW = "RAND()";
const DRAWN_TABLE = "HSTACK(RAND(),A3,2)";
const DRAWS: readonly FormulaValue[] = [10, 20, 30, 40, 50];

/** What a range or an array constant such as `{1,2}` holds. */
const valuesOf = (range: string): number[] => (range.startsWith("{") ? range.slice(1, -1).split(",").map(Number) : COLUMN);

const drawsIn = (formula: string): boolean => formula === DRAW || formula === DRAWN_TABLE;

/** The answer of `formula` in B1 of a sheet holding 1 in A1 and an error in A3. */
const beside = (formula: string): unknown =>
  new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: 1 }, { v: formula }], [{ v: "" }], [{ v: "=1/0" }]] }).data[0]?.[1];

/** One call of AGGREGATE over `args`, `RAND()` answering `draws` in turn: its answer and every reader drawing. */
function callOf(args: string[], draws: readonly FormulaValue[] = DRAWS): { answer: unknown; draws: string[] } {
  const drawn: string[] = [];
  const draw = (reader: string): FormulaValue => {
    drawn.push(reader);
    return draws[drawn.length - 1] ?? 0;
  };
  const scalar = (value: FormulaValue): CellValue => (Array.isArray(value) ? 0 : value);
  const written = (formula: string): CellValue => (isSpreadsheetError(formula) ? spreadsheetError(formula) : Number(formula));
  const context: FunctionContext = {
    functionName: "AGGREGATE",
    getCellValue: () => 0,
    getRangeValues: valuesOf,
    getRangeValuesKeepingBlanks: valuesOf,
    getRangeGrid: () => COLUMN.map((value) => [value]),
    evaluateFormula: (formula) => (drawsIn(formula) ? scalar(draw("formula")) : written(formula)),
    evaluateValue: (formula) => (drawsIn(formula) ? draw("value") : written(formula)),
  };
  return { answer: functionRegistry.get("AGGREGATE")?.handler(args, context), draws: drawn };
}

describe("AGGREGATE's reference form calculates a computed argument once", () => {
  const cases: readonly (readonly [string[], unknown, number])[] = [
    [["9", "4", "A1:A4", DRAW], 20, 1],
    [["9", "6", "A1:A4", DRAW], 20, 1],
    [["9", "6", "A1:A4", "A1:A4", DRAW], 30, 1],
    [["9", "4", "A1:A4", "1+1"], VALUE_ERROR, 0],
    [["9", "4", DRAW], 10, 1],
    [["9", "6", DRAW], 10, 1],
    [["9", "4", "A1:A4", DRAW, DRAW], 40, 2],
    [["9", "6", "A1:A4", DRAW, DRAW], 40, 2],
    [["9", "6", "A1:A4", "", DRAW], 20, 1],
    [["1", "4", "A1:A4", DRAW], 4, 1],
    [["2", "6", "A1:A4", DRAW], 5, 1],
    [["3", "6", "A1:A4", DRAW], 5, 1],
  ];
  cases.forEach(([args, answer, count]) => {
    it(`AGGREGATE(${args.join(",")}): ${String(answer)} from ${count} draw(s)`, () => {
      const call = callOf(args);
      assert.equal(call.answer, answer);
      assert.equal(call.draws.length, count);
    });
  });

  it("an error drawn is the answer where errors are kept, left out where they are skipped", () => {
    const draws = [DIV_ZERO_ERROR, 10];
    assert.deepEqual(callOf(["9", "4", "A1:A4", DRAW], draws), { answer: DIV_ZERO_ERROR, draws: ["value"] });
    assert.deepEqual(callOf(["9", "6", "A1:A4", DRAW], draws), { answer: 10, draws: ["value"] });
  });

  it("a zero drawn is summed from that one draw", () => {
    assert.deepEqual(callOf(["9", "6", "A1:A4", DRAW], [0, 1]), { answer: 10, draws: ["value"] });
    assert.deepEqual(callOf(["9", "4", "A1:A4", DRAW], [0, 1]), { answer: 10, draws: ["value"] });
  });

  it("a table drawn with errors left out is summed from that one draw", () => {
    const draws = [[[1, DIV_ZERO_ERROR, 2]], [[100]]];
    assert.deepEqual(callOf(["9", "6", "A1:A4", DRAWN_TABLE], draws), { answer: 13, draws: ["value"] });
  });

  it("draws a chart again, so the cell shows the chart drawn last", () => {
    const direct = [1, 4, 6].map((option) => `=IF(AGGREGATE(3,${option},SPARKLINE({1,2}),SPARKLINE({3,4})),"","")`);
    const chosen = [2, 3, 6, 7].map((option) => `=IF(AGGREGATE(3,${option},IF(TRUE,SPARKLINE({1,2}),0),SPARKLINE({3,4})),"","")`);
    [...direct, ...chosen].forEach((formula) => assert.deepEqual(shownChart(formula), [3, 4], formula));
  });

  it("sums a drawn table with errors left out from its one draw on a sheet", () => {
    assert.equal(beside(`=AGGREGATE(9,6,A1,${DRAWN_TABLE})`), beside("=3+RAND()"));
  });

  it("calculates an argument that raises an error again, with main's diagnostic", () => {
    const sheet = { name: "S", data: [[{ v: 1 }, { v: "=AGGREGATE(9,6,A1,RAND()+ABS())" }]] };
    const { data, errors } = new SpreadsheetEngine().calculate(sheet);
    assert.equal(String(data[0]?.[1]), "#ERROR!");
    assert.deepEqual(
      errors.map((error) => [error.type, error.error]),
      [["unknown", "ABS requires at least 1 argument"]],
    );
  });
});

describe("AGGREGATE's reference form answers as on main where a value is no faithful stand-in", () => {
  const column = [1, "3", true, "", "=1/0", "=SUBTOTAL(9,A1:A2)", 5, "x", '=""', 7].map((value) => [value]);
  const pins: readonly (readonly [string, CellValue])[] = [
    ['=AGGREGATE(9,4,A1,IF(TRUE,"3",0))', 4],
    ['=AGGREGATE(2,4,A1,HSTACK("3"))', 1],
    ["=AGGREGATE(9,4,A1,HSTACK(TRUE))", 1],
    ["=AGGREGATE(9,6,A1,HSTACK(TRUE))", 1],
    ["=AGGREGATE(1,6,A1,EXPAND(A1,3,1,))", 0.5],
    ["=AGGREGATE(2,4,A1,EXPAND(A1,3,1,))", 2],
    ["=AGGREGATE(9,4,A1,IFERROR(NA(),(A1,A3)))", "#VALUE!"],
    ["=AGGREGATE(9,4,A1,1/0)", "#DIV/0!"],
    ["=AGGREGATE(9,6,A1,1/0)", 1],
    ["=AGGREGATE(9,6,1/0)", 0],
    ['=AGGREGATE(3,4,A1,UPPER("x"))', 2],
    ['=AGGREGATE(2,4,A1,UPPER("x"))', 1],
    ["=AGGREGATE(2,4,A1,NOT(FALSE))", 2],
    ["=AGGREGATE(9,4,A1,ABS(A2))", 4],
    ["=AGGREGATE(9,4,A1,INDEX(A1:A10,2))", 4],
    ["=AGGREGATE(9,6,A1:A10,ABS(A5))", 20],
    ["=AGGREGATE(4,6,A1,ERROR.TYPE(1/0))", 2],
  ];
  pins.forEach(([formula, expected]) => {
    it(formula, () => {
      const answer = valueBelow(column, formula);
      assert.equal(typeof answer === "object" && answer !== null ? String(answer) : answer, expected);
    });
  });
});

describe("readsAsOneValue", () => {
  it("holds for calls of built-ins answering no reference and no table", () => {
    ["RAND()", "ABS(-2)", ' LEN("a:b") ', "1/ABS(2)", "NOT(FALSE)", 'UPPER("x")'].forEach((text) => assert.equal(readsAsOneValue(text), true, text));
  });
  it("fails for no call, a reference, a choice, a table, a union, a sheet or an unknown name", () => {
    [
      "",
      "1+1",
      '"3"',
      "A1",
      "INDEX(A1:A4,2)",
      "IF(TRUE,1,2)",
      "IFERROR(1,2)",
      "LET(x,1,x)",
      "SEQUENCE(3)",
      "HSTACK(1)",
      "ABS(A1:A3)",
      "(A1,A3)",
      "SUM(Sheet2!A1)",
      "K()",
      "ABS(A1#)",
      "SPARKLINE(1)",
      "LEN(DSUM(A1:B3,1,C1:C2))",
    ].forEach((text) => assert.equal(readsAsOneValue(text), false, text));
  });
});

describe("keepsReading", () => {
  it("holds for references, logicals and built-ins deciding nothing anew", () => {
    ["RAND()", "A1:A3*2", "HSTACK(RAND(),TRUE)", 'LEN("SPARKLINE(1)")', ""].forEach((text) => assert.equal(keepsReading(text), true, text));
  });
  it("fails for a chart, a choice, a reference answer, a name a call may invoke, a database function or no built-in", () => {
    [
      "SPARKLINE({1,2})",
      "LEN(sparkline(A1))",
      "BYROW(A1:A2,SPARKLINE)",
      "IF(RAND()<0.2,{3,4},{1,2})",
      "CHOOSE(2,A1,A2)",
      "INDEX(A1:A4,2)",
      "MAP(A1:A2,f)",
      "DSUM(A1:B3,1,C1:C2)",
      "f(1)",
    ].forEach((text) => assert.equal(keepsReading(text), false, text));
  });
});

describe("writtenValue", () => {
  it("writes a number, text, logical or error as the operand reading as it", () => {
    assert.equal(writtenValue(2), "2");
    assert.equal(writtenValue('a"b'), '"a\\"b"');
    assert.equal(writtenValue(true), "TRUE");
    assert.equal(writtenValue(false), "FALSE");
    assert.equal(writtenValue(DIV_ZERO_ERROR), "#DIV/0!");
  });
  it("writes nothing for a table or no value", () => {
    assert.equal(writtenValue([[1]]), null);
    assert.equal(writtenValue(undefined), null);
  });
});

/** The answer of `formula` below A1:A4 holding 1 to 4, `RAND()` answering `draws` in turn, and how many it answered. */
function drawnBelow(formula: string, draws: readonly number[]): { answer: CellValue; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const queue = [...draws];
  const drawn = { count: 0 };
  const scripted: FunctionDefinition = { ...rand, handler: () => ((drawn.count += 1), queue.shift() ?? 0) };
  functionRegistry.register(scripted);
  try {
    return { answer: valueBelow([[1], [2], [3], [4]], formula), draws: drawn.count };
  } finally {
    functionRegistry.register(rand);
  }
}

describe("a choice in AGGREGATE's reference form (functions 1–13) is decided once", () => {
  const DECIDED_LOW = [0.1, 0.9];
  (
    [
      ["=AGGREGATE(9,4,A1:A4,IF(RAND()<0.5,{1,2},{3,4}))", 13],
      ["=AGGREGATE(9,6,A1:A4,IF(RAND()<0.5,{1,2},{3,4}))", 13],
      ["=AGGREGATE(9,4,A1:A4,IF(RAND()>=0.5,{1,2},{3,4}))", 17],
      ["=AGGREGATE(9,4,A1:A4,IF(RAND()>=0.5,5,6))", 16],
      ["=AGGREGATE(9,6,A1:A4,IF(RAND()>=0.5,{5,1},{6,1}))", 17],
      ["=AGGREGATE(4,4,A1:A4,IF(RAND()<0.5,{9,1},{0,0}))", 9],
      ["=AGGREGATE(3,4,A1:A4,CHOOSE(1+(RAND()<0.5),{1,2,3},{4}))", 5],
    ] as const
  ).forEach(([formula, answer]) => {
    it(`${formula} answers ${answer} from the first of its draws`, () => {
      assert.deepEqual(drawnBelow(formula, DECIDED_LOW), { answer, draws: 1 });
    });
  });

  it("decides each choice written on its own", () => {
    const formula = "=AGGREGATE(9,4,A1:A4,IF(RAND()<0.5,{1,2},{3,4}),IF(RAND()<0.5,{1,2},{3,4}))";
    assert.deepEqual(drawnBelow(formula, [0.1, 0.9, 0.9, 0.9]), { answer: 20, draws: 2 });
  });

  it("leaves k's one reading in functions 14–19 as it was", () => {
    assert.deepEqual(drawnBelow("=AGGREGATE(14,4,A1:A4,IF(RAND()<0.5,1,2))", DECIDED_LOW), { answer: 4, draws: 1 });
  });

  it("still reads a one-value choice again where errors are left out, as the function reads the choice itself", () => {
    assert.equal(drawnBelow("=AGGREGATE(9,6,A1:A4,IF(RAND()>=0.5,5,6))", DECIDED_LOW).draws, 2);
  });

  it("answers a reference a choice picks as before", () => {
    assert.deepEqual(drawnBelow("=AGGREGATE(9,4,A1:A4,IF(RAND()<0.5,A1:A2,A3))", [0.1]), { answer: 13, draws: 1 });
  });
});
