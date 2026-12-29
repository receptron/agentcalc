/** AGGREGATE's reference form (functions 1–13) calculates a computed argument once: the value telling its kind, or
 *  dropping its errors, is handed on as written where reading that value is how the function reads the text. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { isCellFreeChoice, keepsReading, readsAsOneValue, writtenValue } from "../../src/engine/aggregateCalculated.ts";
import { functionRegistry, type FunctionContext, type FunctionDefinition } from "../../src/engine/registry.ts";
import { DIV_ZERO_ERROR, isSpreadsheetError, spreadsheetError, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { shownChart, valueBelow } from "./formulaAnswers.ts";
import { isHeldValueCall } from "../../src/engine/functions/let-lambda.ts";
import { HELD_VALUE } from "../../src/engine/boundNames.ts";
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
  // A drawn argument is handed on as the call naming its held value, as LET binds it; the engine answers that call.
  const held = (formula: string): FormulaValue => functionRegistry.get(HELD_VALUE)?.handler([formula.replace(/\D/g, "")], context) ?? VALUE_ERROR;
  const rangeValues = (range: string): CellValue[] => (isHeldValueCall(range) ? [held(range)].flat(2) : valuesOf(range));
  const evaluated = (formula: string): FormulaValue => (isHeldValueCall(formula) ? held(formula) : drawsIn(formula) ? draw("value") : written(formula));
  const context: FunctionContext = {
    functionName: "AGGREGATE",
    getCellValue: () => 0,
    getRangeValues: (range) => rangeValues(range),
    getRangeValuesKeepingBlanks: (range) => rangeValues(range),
    getRangeGrid: () => COLUMN.map((value) => [value]),
    evaluateFormula: (formula) => (drawsIn(formula) ? scalar(draw("formula")) : scalar(evaluated(formula))),
    evaluateValue: evaluated,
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

describe("isCellFreeChoice", () => {
  it("holds for choosing, logical and drawing calls over literals, each given an argument count it takes", () => {
    [
      "IF(RAND()<0.5,{1,2},{3,4})",
      "CHOOSE(1+(RAND()<0.5),{1,2,3},{4})",
      'IFERROR(1/0,"x")',
      "IF(AND(TRUE,NOT(FALSE)),RANDBETWEEN(1,6),2)",
      'IF(TRUE,"a""b",1)',
      "IF (RAND()<0.5,{1;2},-3%)",
    ].forEach((text) => assert.equal(isCellFreeChoice(text), true, text));
  });
  it("fails for a reference, a name, another call, a chart or a call given an argument count it refuses", () => {
    [
      "IF(TRUE,A1,1)",
      "IF(TRUE,SUM(B2#),0)",
      "IF(TRUE,Missing!A1,1)",
      "IF(TRUE,x,1)",
      "IF(ABS(),1,2)",
      "IF(LAMBDA(ABS())(),1,2)",
      'IF(TRUE,CELL("contents"),1)',
      "IF(TRUE,SPARKLINE({1,2}),0)",
      'IF(TRUE,INDIRECT("A1"),1)',
      "IF(NOW()>0,1,2)",
      "IF(TRUE)",
      "NOT()",
      "IF([B2],1,2)",
      "IF(TRUE,1B2,2)",
      "IF([ABS()],1,2)",
      'IF([1]CELL("contents"),1,2)',
      "1IF(TRUE,1,2)",
      "IF(TRUE,'x',1)",
      "IF(1E5>0,1,2)",
      'IF(""NOT(),1,2)',
      'IF("x"AND(),1,2)',
      'IF(""CHOOSE(1),1,2)',
    ].forEach((text) => assert.equal(isCellFreeChoice(text), false, text));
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

  it("decides a choice once beside another reference", () => {
    assert.deepEqual(drawnBelow("=AGGREGATE(9,4,A1:A4,IF(RAND()<0.5,{1,2},{3,4}),A1)", DECIDED_LOW), { answer: 14, draws: 1 });
  });

  it("leaves k's one reading in functions 14–19 as it was", () => {
    assert.deepEqual(drawnBelow("=AGGREGATE(14,4,A1:A4,IF(RAND()<0.5,1,2))", DECIDED_LOW), { answer: 4, draws: 1 });
  });

  it("draws a choice of values once where errors are left out, and each of two such choices once", () => {
    const once = (formula: string, bound: string, draws: number[]): void => assert.deepEqual(drawnBelow(formula, draws), drawnBelow(bound, draws), formula);
    once("=AGGREGATE(9,6,A1:A4,IF(RAND()>=0.5,5,6))", "=LET(c,IF(RAND()>=0.5,5,6),AGGREGATE(9,6,A1:A4,c))", DECIDED_LOW);
    const choice = "IF(RAND()<0.5,{1,2},{3,4})";
    once(`=AGGREGATE(9,4,A1:A4,${choice},${choice})`, `=LET(c,${choice},d,${choice},AGGREGATE(9,4,A1:A4,c,d))`, [0.1, 0.9, 0.1]);
  });

  it("decides a choice reading cells once, as its decision bound by LET", () => {
    const bound = "=LET(t,RAND()<0.5,AGGREGATE(9,4,A1:A4,IF(t,A1:A2,A3)))";
    assert.deepEqual(drawnBelow("=AGGREGATE(9,4,A1:A4,IF(RAND()<0.5,A1:A2,A3))", [0.1, 0.1]), drawnBelow(bound, [0.1, 0.1]));
    assert.deepEqual(drawnBelow(bound, [0.1, 0.1]), { answer: 13, draws: 1 });
  });
});

const row = (...cells: string[]) => cells.map((v) => ({ v }));
const sheetOf = (data: { v: string }[][]) => new SpreadsheetEngine().calculate({ name: "S", data });
const errorsOf = (data: { v: string }[][]) => sheetOf(data).errors.map((error) => [error.type, error.error]);

describe("a choice AGGREGATE's functions 1–13 still read ahead, so other cells and diagnostics stay as on main", () => {
  it("keeps the spill a choice reads ahead of the reference beside it", () => {
    ["IF(TRUE,SUM(B2#),0)", "IF(TRUE,B2+1,0)"].forEach((choice, at) => {
      const data = [row(`=AGGREGATE(9,6,C1,${choice})`, "", "=SEQUENCE(2)"), row("", "=SEQUENCE(1,2,10)")];
      const cells = sheetOf(data).data.map((cells) => cells.slice(0, 3).map(String));
      assert.deepEqual(
        cells,
        [
          [["21", "11"][at], "", "#SPILL!"],
          ["", "10", "11"],
        ],
        choice,
      );
    });
  });

  it("reports the choice's failure, or its loop, before a refusal or a later argument's failure", () => {
    assert.deepEqual(errorsOf([row("=AGGREGATE(9,4,1,IF(ABS(),1,2))")]), [["unknown", "ABS requires at least 1 argument"]]);
    assert.deepEqual(errorsOf([row("=AGGREGATE(9,4,1,IF(TRUE,A1+1,2))")]), [["circular", "Circular reference: the cell is part of a loop"]]);
    // Both arguments are bound as LET binds them, in written order, so the first one's failure is reported.
    assert.deepEqual(errorsOf([row("=AGGREGATE(9,4,ABS(),IF(SUM(),1,2))")]), [["unknown", "ABS requires at least 1 argument"]]);
  });

  it("reads a failing choice ahead of a reference beside it, so the failure, spills and charts stay as on main", () => {
    const spill = (choiceCell: string, option: number) => [
      row(`=AGGREGATE(9,${option},C1,IF(ABS(),1,2))`, choiceCell, "=SEQUENCE(2)"),
      row("", "=SEQUENCE(1,2,10)"),
    ];
    const cells = sheetOf(spill("=SUM(B2#)", 4)).data.map((cells) => cells.slice(0, 3).map(String));
    assert.deepEqual(cells, [
      ["#ERROR!", "21", "#SPILL!"],
      ["", "10", "11"],
    ]);
    const charted = new SpreadsheetEngine().calculate({ name: "S", data: spill('=IFERROR(SPARKLINE(B2#),"")', 6) });
    assert.deepEqual(
      charted.sparklines?.map(({ chart }) => chart.values),
      [[10, 11]],
    );
    ["Missing!A1", "A1"].forEach((reference) => {
      ["IF(ABS(),1,2)", "IF(LAMBDA(ABS())(),1,2)", "CHOOSE(ABS(),1,2)"].forEach((choice) => {
        assert.deepEqual(errorsOf([row(`=AGGREGATE(9,4,${reference},${choice})`)]), [["unknown", "ABS requires at least 1 argument"]], choice);
      });
    });
  });
});

describe("a calculation reading a cell, beside options that read a spill", () => {
  it("refuses a call written straight after a string, keeping main's grid inside a bracketed formula", () => {
    const data = [row('=[AGGREGATE(9,C1,IFERROR(""INDIRECT("B2"),"2"))]', "", "=SEQUENCE(2,1,4)"), row("", "=SEQUENCE(1,2,10)")];
    assert.deepEqual(
      sheetOf(data).data.map((cells) => cells.slice(0, 3).map(String)),
      [
        ["[2]", "", "4"],
        ["", "#SPILL!", "5"],
      ],
    );
  });

  it("reads a calculation reading a cell after the options, which may win a spill first, as on main", () => {
    [
      ["ISERROR(B2)", "1"],
      ['IFERROR(1B2,"2")', "2"],
      ['IFERROR(1.B2,"2")', "2"],
      ['IFERROR(1$B$2,"2")', "2"],
      ['IFERROR(.1B2,"2")', "2"],
      ['IFERROR(.B2,"2")', "2"],
      ['IFERROR($$B2,"2")', "2"],
      ['IFERROR(TRUE$B2,"2")', "2"],
      ['IFERROR([B2],"2")', "2"],
      ['IFERROR([INDIRECT("B2")],"2")', "2"],
    ].forEach(([arg, expected]) => {
      const data = [row(`=AGGREGATE(9,C1,${arg})`, "", "=SEQUENCE(2,1,4)"), row("", "=SEQUENCE(1,2,10)")];
      assert.deepEqual(
        sheetOf(data).data.map((cells) => cells.slice(0, 3).map(String)),
        [
          [expected, "", "4"],
          ["", "#SPILL!", "5"],
        ],
        arg,
      );
    });
  });
});

describe("a choice AGGREGATE's functions 1–13 read ahead where its syntax may read a cell or call", () => {
  it("reads ahead a choice the evaluator reads a cell or a call in by other syntax, as on main", () => {
    [
      ["IF([B2],1,2)", 0],
      ["IF(TRUE,1B2,2)", 110],
    ].forEach(([choice, answer]) => {
      const sheet = sheetOf([row(`=AGGREGATE(9,6,C1,${choice})`, '=IFERROR(SPARKLINE(B2#),"")', "=SEQUENCE(2)"), row("", "=SEQUENCE(1,2,10)")]);
      assert.deepEqual(
        sheet.data.map((cells) => cells.slice(0, 3).map(String)),
        [
          [String(answer), "", "#SPILL!"],
          ["", "10", "11"],
        ],
        String(choice),
      );
      assert.deepEqual(
        sheet.sparklines?.map(({ chart }) => chart.values),
        [[10, 11]],
        String(choice),
      );
    });
    [
      ['IF(""NOT(),1,2)', "NOT requires at least 1 argument"],
      ['IF("x"AND(),1,2)', "AND requires at least 1 argument"],
      ['IF(""CHOOSE(1),1,2)', "CHOOSE requires at least 2 arguments"],
    ].forEach(([choice, failure]) => {
      const sheet = sheetOf([row(`=[AGGREGATE(9,4,C1,${choice})]`, '=IFERROR(SPARKLINE(B2#),"")', "=SEQUENCE(2)"), row("", "=SEQUENCE(1,2,10)")]);
      assert.deepEqual(
        sheet.data.map((cells) => cells.slice(0, 3).map(String)),
        [
          ["#ERROR!", "", "#SPILL!"],
          ["", "10", "11"],
        ],
        choice,
      );
      assert.deepEqual(
        sheet.sparklines?.map(({ chart }) => chart.values),
        [[10, 11]],
        choice,
      );
      ["Missing!A1", "A1"].forEach((reference) => {
        assert.deepEqual(errorsOf([row(`=[AGGREGATE(9,4,${reference},${choice})]`)]), [["unknown", failure]], `${reference} ${choice}`);
      });
    });
    [4, 6].forEach((option) => {
      assert.deepEqual(errorsOf([row(`=AGGREGATE(9,${option},Missing!A1,IF([ABS()],1,2))`)]), [["unknown", "ABS requires at least 1 argument"]]);
      assert.deepEqual(errorsOf([row(`=AGGREGATE(9,${option},Missing!A1,IF([1]CELL("contents"),1,2))`)]), [
        ["circular", "Circular reference: the cell is part of a loop"],
      ]);
    });
  });

  it("reads ahead a CELL that reads its own cell, so the loop is reported first", () => {
    ['IF(TRUE,CELL("contents"),1)', 'IF(TRUE,CELL("type"),1)'].forEach((choice) => {
      assert.deepEqual(errorsOf([row(`=AGGREGATE(9,4,Missing!A1,${choice})`)]), [["circular", "Circular reference: the cell is part of a loop"]], choice);
    });
  });

  it("draws the chart a refused call's choice draws", () => {
    assert.deepEqual(shownChart('=IFERROR(AGGREGATE(9,4,1,IF(TRUE,SPARKLINE({1,2}),0)),"")'), [1, 2]);
  });
});
