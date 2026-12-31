// A range ending at a reference-passing IFERROR, IFNA or LET in a choosing call's answer answers as the range written
// there, for the aggregates reading it (#992); SUMIF, COUNTIF, a call lifted over it, and any other reader, as on main.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

// A1 = 1, A2 = 2, A3 = 7: the issue's sheet. The formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [2], [7]];
// A2 blank: a passed range keeps its blank cell, as the range written there does.
const BLANK_ROWS: StoredCellValue[][] = [[1], [""], [7]];
// A3 holds an error: a catcher passing A3 passes nothing (#841), one falling back to A2 passes A2.
const ERROR_ROWS: StoredCellValue[][] = [[1], [2], ["=1/0"]];
const NA_ROWS: StoredCellValue[][] = [[1], [2], ["=NA()"]];
const EMPTY_TEXT_ROWS: StoredCellValue[][] = [[1], ['=""'], [7]];
const NESTED_TOTAL_ROWS: StoredCellValue[][] = [[1], ["=SUBTOTAL(9,A1)"], [7]];
const NA_MIDDLE_ROWS: StoredCellValue[][] = [[1], ["=NA()"], [7]];

/** What `formula` answers in A4 below ROWS, with the workbook name `name` referring to `refersTo`. */
const belowWithName = (formula: string, refersTo: string, name = "D"): CellValue => {
  const data = [...ROWS.map((row) => row.map((v) => ({ v }))), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names: [{ name, scope: "workbook", refersTo }] }]);
  return shown(sheet?.data[3]?.[0] ?? null);
};

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** Each formula answers as its written form, with the chain written as the range it bounds. */
const expectWritten = (rows: StoredCellValue[][], pairs: readonly (readonly [string, string])[]): void =>
  pairs.forEach(([formula, written]) => assert.deepEqual(shown(valueBelow(rows, formula)), shown(valueBelow(rows, written)), formula));

/** A workbook function answering 1, 2, … on each call, counted from its own `calls`. */
function ticking(name: string, counter: { calls: number }): FunctionDefinition {
  return { name, minArgs: 1, maxArgs: 2, handler: () => (counter.calls += 1) };
}

const ticked = (formula: string, name = "TICK"): { answer: CellValue; calls: number } => {
  const counter = { calls: 0 };
  const answer = functionRegistry.withOverlay(new Map([[name, ticking(name, counter)]]), () => shown(valueBelow(ROWS, formula)));
  return { answer, calls: counter.calls };
};

const expectAnswers = (rows: StoredCellValue[][], cases: readonly (readonly [string, CellValue])[]): void =>
  cases.forEach(([formula, expected]) => assert.deepEqual(shown(valueBelow(rows, formula)), expected, formula));

describe("a chosen range ending at a passing IFERROR, IFNA or LET", () => {
  it("answers the range under an aggregate, as the issue's formulas", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR(A3,A3),1))", 10],
      ["=SUM(IF(TRUE,A1:LET(x,A3,x),1))", 10],
      ["=AND(IF(TRUE,A1:IFERROR(A3,A3),1))", true],
    ]);
  });

  it("answers as the written range for each reader and choice", () => {
    expectWritten(ROWS, [
      ["=MAX(IF(TRUE,IFERROR(A3,A3):A1,1))", "=MAX(IF(TRUE,A3:A1,1))"],
      ["=MIN(IF(TRUE,A1:IFERROR(A3,A3),1))", "=MIN(IF(TRUE,A1:A3,1))"],
      ["=AVERAGE(CHOOSE(1,A1:IFNA(A3,A3),1))", "=AVERAGE(CHOOSE(1,A1:A3,1))"],
      ["=SUM(IFERROR(1/0,A1:IFERROR(A3,A3)))", "=SUM(IFERROR(1/0,A1:A3))"],
      ["=SUM(IF(FALSE,1,(A1:IFERROR(A3,A3))))", "=SUM(IF(FALSE,1,(A1:A3)))"],
      ["=OR(CHOOSE(1,A1:IFNA(A3,A3),FALSE))", "=OR(CHOOSE(1,A1:A3,FALSE))"],
      ["=XOR(IF(TRUE,A1:IFERROR(A3,A3),1))", "=XOR(IF(TRUE,A1:A3,1))"],
      ["=COUNT(SWITCH(1,1,A1:LET(x,A3,y,x,y)))", "=COUNT(SWITCH(1,1,A1:A3))"],
      ["=SUM(IF(A1=1,S!A1:IFERROR(S!A3,S!A3),1))", "=SUM(IF(A1=1,S!A1:S!A3,1))"],
      ["=ROWS(IFS(TRUE,A1:IFERROR(A3,A3)))", "=ROWS(IFS(TRUE,A1:A3))"],
      ["=SUM(IFS(TRUE,A1:IFERROR(A3,A3)))", "=SUM(IFS(TRUE,A1:A3))"],
      ["=SUM(IFNA(NA(),A1:IFERROR(A3,A3)))", "=SUM(IFNA(NA(),A1:A3))"],
      ["=SUM(LET(y,1,IFERROR(A1,A1):IFNA(A3,A3)))", "=SUM(LET(y,1,A1:A3))"],
    ]);
    expectWritten(BLANK_ROWS, [["=COUNT(IF(TRUE,A1:IFERROR(A3,A3),1))", "=COUNT(IF(TRUE,A1:A3,1))"]]);
  });

  // Each answer is origin/main's for the same formula; this change leaves them.
  it("reads as on main for any other chain, a calculated catcher and a call lifted over the choice included", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR(1/0,A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IFERROR(A3,A3):A2,1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:LET(x,A3,x+0),1))", "#VALUE!"],
      ["=ABS(IF(TRUE,A1:IFERROR(A3,A3),1))", "#VALUE!"],
      ["=IF(A1=1,IFNA(A3,A3):A1,1)*2", "#VALUE!"],
      ["=SUMIF(IF(TRUE,A1:IFERROR(A3,A3),1),1)", 0],
      ["=COUNTIF(IF(TRUE,A1:IFNA(A3,A3),1),1)", 0],
    ]);
    expectAnswers(BLANK_ROWS, [["=COUNTA(IF(TRUE,A1:IFNA(A3,A3),1))", 1]]);
  });

  it("reads a catcher's name spaced from its bracket as no call, answering what that text answers alone", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR (A3,A3),1))", "#NAME?"],
      ["=IFERROR (A3,A3)", "#NAME?"],
    ]);
  });
});

describe("a chosen range chain left as on main", () => {
  // The formula stands in A4: an end at A4 is its own cell, read only by a call that reads the argument.
  it("reads no end ahead of the call reading the argument", () => {
    expectAnswers(ROWS, [
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:IFERROR(A4,A4),1))", 1],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:IFNA(A4,A4),1))", 1],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:LET(x,A4,x),1))", 1],
      ["=SUM(FILTER(A1:A3,A1:A3>0,IF(TRUE,A1:IFERROR(A4,A4),1)))", 10],
      ["=ISOMITTED(IF(TRUE,A1:LET(x,A4,x),1))", false],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(A4>0,A1:IFERROR(A3,A3),1))", 1],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:IFERROR(A4,A4),INDEX(A1:A3,1)))", 1],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:IFERROR(A4,A4),B1:B2))", 1],
      ["=IFERROR(COUNTIF(NA(),IF(TRUE,A1:IFERROR(A4,A4),1)),99)", 99],
      ["=IFERROR(ROUND(NA(),IF(TRUE,A1:IFERROR(A4,A4),1)),99)", 99],
      ["=ABS(1,IF(TRUE,A1:IFERROR(A4,A4),1))", "#ERROR!"],
    ]);
    expectWritten(ROWS, [["=SUM(XLOOKUP(9,A1:A3,A1:A3,IF(TRUE,A1:IFERROR(A3,A3),1)))", "=SUM(XLOOKUP(9,A1:A3,A1:A3,IF(TRUE,A1:A3,1)))"]]);
  });
});

describe("a chosen range chain left as on main for other arguments and readers", () => {
  // A call lifted over the aggregate evaluates it again, so a resolved chain would add up two decisions of one draw.
  it("reads a choice a draw or the clock decides as on main", () => {
    const counted = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws([0.2, 0.8], () => shown(valueBelow(ROWS, formula)));
    assert.deepEqual(counted("=SUM(IFERROR(SUM(IF(RAND()<0.5,A1:IFERROR(A3,A3),1))+A1:A2,20))"), { answer: 23, draws: 2 });
    assert.deepEqual(counted("=SUM(IF(RAND()<2,A1:IFERROR(A3,A3),1))"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(counted("=SUM(IFERROR(SUM(IF(REDUCE(1,{100},RANDBETWEEN)<50,A1:IFERROR(A3,A3),1))+A1:A2,20))"), { answer: 22, draws: 2 });
    assert.deepEqual(counted("=SUM(IFERROR(SUM(IF(RAND()<0.5,IF(TRUE,A1:IFERROR(A3,A3),1),A1:IFERROR(A3,A3)))+A1:A2,20))"), { answer: 40, draws: 2 });
    assert.deepEqual(
      counted("=SUM(IFERROR(OR(IF(RAND()<0.5,IF(TRUE,A1:IFERROR(A3,A3),1),A1:IFERROR(A3,A3)))+A1:A2,20))"),
      counted("=SUM(IFERROR(OR(IF(RAND()<0.5,IF(TRUE,A1:LET(x,A3,x+0),1),A1:LET(x,A3,x+0)))+A1:A2,20))"),
    );
    expectAnswers(ROWS, [["=SUM(IF(NOW()>0,A1:LET(x,A3,x),1))", "#VALUE!"]]);
    // Spellings the name scan does not read as plain: an absolute reference, a quoted sheet name, a leading-dot number.
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR(A$3,A$3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:LET(a,A$3,a),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:LET(a,$A$3,a),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:LET(_,'S'!A3,_),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IFERROR($A3,$A3),1))", "#VALUE!"],
      ["=SUM(IF(.5<1,A1:IFERROR(A3,A3),1))", "#VALUE!"],
    ]);
  });

  // Each filters, counts from the text or reads another argument first: none is a permitted reader.
  it("reads a chain under any other reader as on main", () => {
    expectAnswers(NESTED_TOTAL_ROWS, [
      ["=SUBTOTAL(9,IF(TRUE,A1:IFERROR(A3,A3),1))", "#VALUE!"],
      ["=AGGREGATE(9,0,IF(TRUE,A1:IFERROR(A3,A3),1))", "#VALUE!"],
    ]);
    expectAnswers(NA_MIDDLE_ROWS, [['=LARGE(IF(TRUE,A1:IFERROR(A3,A3),1),"bad")', "#VALUE!"]]);
    expectAnswers(EMPTY_TEXT_ROWS, [
      ["=AVERAGEA(IF(TRUE,A1:IFERROR(A3,A3),1))", "#VALUE!"],
      ["=MINA(IF(TRUE,A1:LET(x,A3,x),1))", "#VALUE!"],
    ]);
  });

  // A workbook function handed by name may answer anew, so a lift deciding the choice again reads as on main.
  it("reads a choice a workbook function handed by name decides as on main", () => {
    assert.deepEqual(ticked("=SUM(IFERROR(SUM(IF(REDUCE(1,{1},TICK)=1,A1:IFERROR(A3,A3),1))+A1:A2,20))+TICK(1)"), { answer: 26, calls: 3 });
    assert.deepEqual(ticked("=SUM(IFERROR(SUM(IF(REDUCE(1,{1},ABC1)=1,A1:IFERROR(A3,A3),1))+A1:A2,20))+ABC1(1,1)", "ABC1"), { answer: 26, calls: 3 });
    const C = "A1:IFERROR(A3,A3)";
    assert.deepEqual(ticked(`=SUM(IFERROR(SUM(IF(LET(x,REDUCE(1,{1},TICK),TICK,1,x)=2,${C},${C}))+A1:A2,20))+TICK(1,1)`), { answer: 45, calls: 5 });
    assert.deepEqual(
      ticked("=SUM(IFERROR(OR(IF(REDUCE(1,{1},TICK)=1,A1:IFERROR(A3,A3),1))+A1:A2,20))+TICK(1)"),
      ticked("=SUM(IFERROR(OR(IF(REDUCE(1,{1},TICK)=1,A1:LET(x,A3,x+0),1))+A1:A2,20))+TICK(1)"),
    );
  });

  it("leaves a catcher passing a cell that holds an error passing nothing, its sibling draw untaken, as on main", () => {
    const counted = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws([0.2, 0.8], () => shown(valueBelow(ERROR_ROWS, formula)));
    assert.deepEqual(counted("=IFERROR(IF(TRUE,A1:IFERROR(A3,A3),1)+RAND(),RAND())"), { answer: 0.2, draws: 1 });
    assert.deepEqual(counted("=IFERROR(IF(TRUE,A1:IFNA(A3,A3),1)+RAND(),RAND())"), { answer: 0.2, draws: 1 });
  });

  it("counts nothing through a catcher passing a cell that holds an error, as on main", () => {
    expectAnswers(NA_ROWS, [
      ["=COUNT(IF(TRUE,A1:IFERROR(A3,A3),1))", 0],
      ["=COUNT(IF(TRUE,A1:IFNA(A3,A3),1))", 0],
    ]);
  });

  it("passes the fallback of a catcher whose first cell holds an error, as the range written there", () => {
    expectWritten(NA_ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR(A3,A2),1))", "=SUM(IF(TRUE,A1:A2,1))"],
      ["=SUM(IF(TRUE,A1:IFNA(A3,A2),1))", "=SUM(IF(TRUE,A1:A2,1))"],
    ]);
  });
});

describe("a chosen range chain in a formula that draws anywhere", () => {
  // A draw in a sibling argument lifts the call and decides it again, so the chain is read as on main, draws and all.
  it("reads the chain as on main, with main's draws", () => {
    const counted = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws([0.2, 0.8], () => shown(valueBelow(ROWS, formula)));
    assert.deepEqual(counted("=SUM(IF(RAND()<0.5,1,A1):A1,LET(y,1,IFERROR(A1,A1):IFNA(A3,A3)))"), { answer: "#VALUE!", draws: 2 });
    assert.deepEqual(counted("=SUM(LET(y,1,IFERROR(A1,A1):IFNA(A3,A3)),IF(RAND()<0.5,1,A1):A1)"), { answer: "#VALUE!", draws: 2 });
    assert.deepEqual(counted("=COUNT(IF(RAND()<0.5,1,A1):A1,LET(y,1,IFERROR(A1,A1):IFNA(A3,A3)))"), { answer: 1, draws: 2 });
    assert.deepEqual(counted("=SUM(RAND(),IF(TRUE,A1:IFERROR(A3,A3),1))"), { answer: "#VALUE!", draws: 1 });
  });

  // A defined name may draw, and the cell's formula scan reads no name as plain unless it is a cell, sheet or bound name.
  it("reads the chain as on main in a formula using a defined name", () => {
    const named = "=SUM(D,IF(TRUE,A1:IFERROR(A3,A3),1))";
    assert.deepEqual(
      withScriptedDraws([0.2, 0.8], () => belowWithName(named, "=RAND()")),
      { answer: "#VALUE!", draws: 1 },
    );
    assert.equal(belowWithName(named, "=1"), "#VALUE!");
  });
});

describe("a cell formula writing more than one chain, or a defined name", () => {
  const R = "A1:IFERROR(A3,A3)";
  const C = `IF(TRUE,${R},1)`;
  // One reader may resolve a chain another cannot follow (a nested context, a LET bound to a table), so both read as on main.
  it("reads every chain as on main", () => {
    expectAnswers(ROWS, [
      [`=SUM(${C},COUNT(${C}))`, "#VALUE!"],
      [`=SUM(COUNT(${C}),${C})`, "#VALUE!"],
      [`=IF(COUNT(${C})>0,SUM(${C}),0)`, 0],
      [`=COUNT(${C},LET(x,SEQUENCE(1),IF(x,${R},1)))`, 1],
      [`=SUM(${C},LET(x,SEQUENCE(1),IF(x,${R},1)))`, "#VALUE!"],
    ]);
    [ROWS, [[1], [""], [""]], [[1], ["x"], ["y"]]].forEach((rows) => expectAnswers(rows, [[`=COUNT(${C},IF(COUNT(${C}),NA(),1))`, 1]]));
  });

  // A reader evaluated inside another call decides from the cell's formula as an outermost one does.
  it("answers as the written range for one chain under a reader nested in another call", () => {
    expectWritten(ROWS, [
      [`=IF(TRUE,SUM(${C}),0)`, "=IF(TRUE,SUM(IF(TRUE,A1:A3,1)),0)"],
      [`=1+SUM(${C})`, "=1+SUM(IF(TRUE,A1:A3,1))"],
    ]);
  });

  // A defined name may draw, even off the grid (`XFE1`) or ahead of a LET binding of its spelling.
  it("reads a chain as on main where the formula uses a defined name, with main's draws", () => {
    const drawn = (formula: string, name: string): { answer: CellValue; draws: number } =>
      withScriptedDraws([0.2, 0.8], () => belowWithName(formula, "=RAND()", name));
    assert.deepEqual(drawn(`=COUNT(${C},IF(XFE1<1,${R},1))`, "XFE1"), { answer: 0, draws: 1 });
    assert.deepEqual(drawn(`=SUM(IF(XFE1<1,${R},1))`, "XFE1"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn(`=COUNT(${C},IF(LET(x,D,D,1,x)<1,${R},1))`, "D"), { answer: 0, draws: 1 });
    assert.deepEqual(drawn(`=SUM(IF(LET(D,D,D)<1,${R},1))`, "D"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn(`=SUM(LET(x,D,D,1,x),${C})`, "D"), { answer: "#VALUE!", draws: 1 });
    assert.equal(belowWithName(`=SUM(${C})`, "=1"), 10);
  });
});

describe("a chosen range chain in a formula calling LAMBDA or a helper that calls back", () => {
  const C = "IF(TRUE,A1:IFERROR(A3,A3),1)";
  const mapped = (order: string, reader: string): string => `=SUM(MAP(${order},LAMBDA(x,IFERROR(${reader}(IF(IF(x,1,A1:A2),A1:IFERROR(A3,A3),1))+0,20))))`;
  // Each pass decides the choice anew, one as a value the chain is followed through and one as a table it is not.
  it("reads the chain as on main on every pass, in either order", () => {
    expectAnswers(ROWS, [
      [mapped("{1,0}", "AND"), 21],
      [mapped("{0,1}", "AND"), 21],
      [mapped("{1,0}", "SUM"), 22],
      [mapped("{0,1}", "SUM"), 22],
      [`=SUM(LAMBDA(x,SUM(${C}))(1))`, "#VALUE!"],
      [`=REDUCE(0,{1},LAMBDA(a,b,a+SUM(${C})))`, "#VALUE!"],
    ]);
    assert.equal(belowWithName("=F(1)", `=LAMBDA(x,SUM(${C}))`, "F"), "#VALUE!");
  });

  // The scan reads the formula as written, so a helper in a branch never taken refuses the chain too.
  it("reads the chain as on main beside a helper that calls back in an untaken branch", () => {
    expectAnswers(ROWS, [[`=IF(TRUE,SUM(${C}),SCAN(0,{1},1))`, "#VALUE!"]]);
    expectWritten(ROWS, [[`=IF(TRUE,SUM(${C}),SUM(1))`, "=IF(TRUE,SUM(IF(TRUE,A1:A3,1)),SUM(1))"]]);
  });
});

describe("a chosen range chain in a database function's criteria formula", () => {
  const run = (grid: StoredCellValue[][]): CellValue => {
    const data = grid.map((row) => row.map((v) => ({ v })));
    return shown(new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[0] ?? null);
  };
  const criteria = (reader: string, end: string): string => `=IFERROR(${reader}(IF(IF(C2,1,B1:B2),${end},1))+0,20)=20`;
  const counted = (reader: string, end: string, [c2, c3]: readonly number[]): CellValue =>
    run([
      ["=DCOUNT(C1:C3,1,D1:D2)", 1, "v", "test"],
      ["", 2, c2 ?? 0, criteria(reader, end)],
      ["", 7, c3 ?? 0, ""],
    ]);
  // Each record evaluates the criteria formula again in the calling cell's context, out of sight of its formula.
  it("reads the chain as on main for every record, in either order", () => {
    [
      [1, 0],
      [0, 1],
    ].forEach((order) => ["AND", "SUM"].forEach((reader) => assert.equal(counted(reader, "B1:IFERROR(B3,B3)", order), 1, `${reader} ${order.join()}`)));
  });

  it("keeps main's answer and draws where the criteria draw", () => {
    const grid: StoredCellValue[][] = [
      ["=SUM(IFERROR(SUM(IF(DSUM(C1:C2,1,D1:D2),B1:IFERROR(B3,B3),1))+B1:B2,20))", 1, "v", "test"],
      ["", 2, 1, "=RAND()>0.5"],
      ["", 7, "", ""],
    ];
    assert.deepEqual(
      withScriptedDraws([0.2, 0.8, 0.4, 0.6], () => run(grid)),
      { answer: 23, draws: 3 },
    );
  });
});
