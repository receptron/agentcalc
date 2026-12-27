// A drawn table at a range place is read before a later range place's error answers, as the same table bound by LET
// is: its own error answers first, and it draws in its written turn. Only a cell's whole formula, one call whose every
// drawing argument is a drawn table at a range place, is read so; every other call, and one with no later error, as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { randomCallsMade } from "../../src/engine/randomCalls.ts";
import { isDrawnTable } from "../../src/engine/drawnTable.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** Each drawn table (a text that calls a draw and can answer no reference), and what SUMIF and XLOOKUP answer and draw
 *  with it before a later #REF!. */
const TABLES: readonly (readonly [string, readonly [unknown, number]])[] = [
  ["RANDARRAY(2)", ["#REF!", 1]],
  ["RANDARRAY(2)/0", ["#REF!", 1]],
  ["RANDARRAY(-1)", ["#VALUE!", 1]],
  ["RANDARRAY(0)", ["#CALC!", 1]],
  ["IF(RAND()<2,RANDARRAY(0))", ["#CALC!", 2]],
  ["INDEX(RANDARRAY(0),1)", ["#CALC!", 1]],
  ["IF(RAND()<2,RANDARRAY(0))+1", ["#CALC!", 2]],
  ["IF(RAND()<0.5,NA(),RANDARRAY(2))", ["#N/A", 1]],
  // A one-cell table whose element is an error is read once, as LET binds it.
  ["ABS(1/RANDARRAY(1,1,0,1,TRUE))", ["#DIV/0!", 1]],
  ["ABS(RANDARRAY(1)/0)", ["#DIV/0!", 1]],
  ["IF(RANDARRAY(1)/0,1,0)", ["#DIV/0!", 1]],
];

describe("a drawn table before a later range error answers as bound by LET", () => {
  TABLES.forEach(([table, expected]) => {
    it(`SUMIF(${table},1,#REF!)`, () => {
      assert.deepEqual(measured(`SUMIF(${table},1,#REF!)`), expected);
      assert.deepEqual(measured(`LET(d,${table},SUMIF(d,1,#REF!))`), expected);
    });
    it(`XLOOKUP(1,${table},#REF!)`, () => {
      assert.deepEqual(measured(`XLOOKUP(1,${table},#REF!)`), expected);
      assert.deepEqual(measured(`LET(d,${table},XLOOKUP(1,d,#REF!))`), expected);
    });
  });
  const others: readonly (readonly [string, readonly [unknown, number]])[] = [
    ["AVERAGEIF(RANDARRAY(0),1,#REF!)", ["#CALC!", 1]],
    ["LOOKUP(1,RANDARRAY(0),#REF!)", ["#CALC!", 1]],
    ["COUNTIFS(RANDARRAY(0),1,#REF!,1)", ["#CALC!", 1]],
    // A criterion the evaluator rewrites as a literal (a logical, a percent, a unary plus) is still the call as written.
    ["SUMIF(RANDARRAY(0),TRUE,#REF!)", ["#CALC!", 1]],
    ["SUMIF(RANDARRAY(0),1%,#REF!)", ["#CALC!", 1]],
    ["SUMIF(RANDARRAY(0),+1,#REF!)", ["#CALC!", 1]],
    ["SUMIF(RANDARRAY(0),0,#REF!)", ["#CALC!", 1]],
  ];
  others.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), expected));
  });
});

describe("arguments before a later range error are read in written order", () => {
  it("SUMIFS(RANDARRAY(2),RANDARRAY(0),1,#REF!,1)", () => {
    assert.deepEqual(measured("SUMIFS(RANDARRAY(2),RANDARRAY(0),1,#REF!,1)"), ["#CALC!", 2]);
    assert.deepEqual(measured("LET(a,RANDARRAY(2),b,RANDARRAY(0),SUMIFS(a,b,1,#REF!,1))"), ["#CALC!", 2]);
  });
  it("a later drawn table is not read once an earlier one is an error", () => {
    assert.deepEqual(measured("SUMIFS(RANDARRAY(0),RANDARRAY(2),1,#REF!,1)"), ["#CALC!", 1]);
  });
  it("an earlier error read as one value answers first, and the table is not drawn", () => {
    assert.deepEqual(measured("XLOOKUP(NA(),RANDARRAY(0),#REF!)"), ["#N/A", 0]);
  });
});

/** Calls outside the rule, each answering and drawing as on main: a call that is not the cell's whole formula, or one
 *  its reference calls' resolution changed; a drawing argument that is no drawn table or not at a range place (a key, a
 *  criterion, a reference call, a catcher, a draw handed by name, a written reference); an earlier range left unread;
 *  or a reference function's base. Some would be safe to read ahead; they are refused on purpose. */
const AS_ON_MAIN: readonly (readonly [string, readonly [unknown, number]])[] = [
  ["(SUMIF(RANDARRAY(0),1,#REF!))", ["#REF!", 0]],
  ["(SUMIF(RANDARRAY(0),1,INDIRECT(RAND())))", ["#REF!", 1]],
  ["SUM(SUMIF(RANDARRAY(0),1,INDIRECT(RAND())))", ["#REF!", 1]],
  ["SUMIF(RANDARRAY(0),1,INDIRECT(RAND()))+0", ["#REF!", 1]],
  ["(SUMIF(RANDARRAY(0),1,INDIRECT(REDUCE(1,{100},RANDBETWEEN))))", ["#REF!", 1]],
  ["SUMIF(RANDARRAY(0),1,OFFSET(RANDARRAY(0),0,0))", ["#VALUE!", 0]],
  ["SUMIFS(RANDARRAY(0)+TRIMRANGE(NA()),RANDARRAY(-1),1,#REF!,1)", ["#REF!", 0]],
  ["SUMIF(RANDARRAY(0)+OFFSET(1,0,0),1,#REF!)", ["#REF!", 0]],
  ["SUMIF(IF(RAND()<2,TRIMRANGE(RANDARRAY(0))),1,#REF!)", ["#REF!", 0]],
  ["SUMIF(IFERROR(RANDARRAY(0),RANDARRAY(2)),1,#REF!)", ["#REF!", 0]],
  ["SUMIF(IFERROR(RANDARRAY(1)/0,1),1,#REF!)", ["#REF!", 0]],
  ["XLOOKUP(1,IFNA(RANDARRAY(1),1),#REF!)", ["#REF!", 0]],
  ["SUMIFS(NOW()/0,RANDARRAY(0),1,#REF!,1)", ["#REF!", 0]],
  ["SUMIFS(IF(RANDBETWEEN(1,100)<50,RANDARRAY(0),NA()),LHS(1,2,7),1,#REF!,1)", ["#REF!", 0]],
  ["SUMIFS(IF(RANDBETWEEN(1,100)<50,RANDARRAY(0),NA()),REDUCE(1,{1},SAMPLE),1,#REF!,1)", ["#REF!", 0]],
  ["SUMIFS(IF(RANDBETWEEN(1,100)<50,RANDARRAY(0),NA()),REDUCE(1,{2},LHS),1,#REF!,1)", ["#REF!", 0]],
  // A call lifted over an array key or criterion is read element by element, as on main.
  ["XLOOKUP({1;2},RANDARRAY(0),#REF!)", ["#REF!", 0]],
  ["SUMIF(RANDARRAY(0),{1;2},#REF!)", ["#REF!", 0]],
  ["SUMIF(IF(1,RANDARRAY(0),SUM),1,#REF!)", ["#REF!", 0]],
  // A formula the evaluator rewrites before reading it (ISOMITTED answered, a function value written) is not the cell's
  // formula as written; a missing sheet fails before the range scan.
  ["SUMIF(RANDARRAY(0),ISOMITTED(1),#REF!)", ["#REF!", 0]],
  ["SUMIF(RANDARRAY(ISOMITTED(1)),1,#REF!)", ["#REF!", 0]],
  ["SUMIF(RANDARRAY(0),(ABS)(1),#REF!)", ["#REF!", 0]],
  ["SUMIFS(RANDARRAY(0),IF(FALSE,Missing!A1,1),1,#REF!,1)", ["#REF!", 0]],
  ["SUMIF(CHOOSE(1,RANDARRAY(0),SUM),1,#REF!)", ["#REF!", 0]],
  ["SUMIFS(TODAY()/0,RANDARRAY(0),1,#REF!,1)", ["#REF!", 0]],
  ["XLOOKUP(RAND(),RANDARRAY(0),#REF!)", ["#REF!", 1]],
  ["XLOOKUP(RANDARRAY(1),RANDARRAY(1),#REF!)", ["#REF!", 2]],
  ["XLOOKUP(INDEX(RAND(),1),IF(RAND()<0.7,NA(),INDEX(RAND(),1)),#REF!)", ["#REF!", 2]],
  ["COUNTIFS({1},RAND(),IF(RAND()<0.5,NA(),RANDARRAY(0)),1,#REF!,1)", ["#REF!", 0]],
  ["SUMIF(RANDARRAY(INT(RAND()*2)),1,INDIRECT(RAND()))", ["#REF!", 1]],
  ["SUMIF(RANDARRAY(INT(RAND()*2)),1,OFFSET(A1,RAND()-2,0))", ["#REF!", 1]],
  ["SUMIF(RANDARRAY(0)+A1,1,ANCHORARRAY(RANDARRAY(2)))", ["#CALC!", 1]],
  ["SUMIF(REDUCE(1,{100},RANDBETWEEN),1,OFFSET(RANDARRAY(2),0,0))", ["#VALUE!", 1]],
  ["SUMIF(RANDARRAY(0),1,OFFSET(REDUCE(1,{100},RANDBETWEEN),0,0))", ["#VALUE!", 1]],
  ["SUMIF(RANDARRAY(0),1,INDIRECT(REDUCE(1,{100},RANDBETWEEN)))", ["#REF!", 1]],
  ["SUMIFS(RANDARRAY(0),REDUCE(1,{100},RANDBETWEEN),1,#REF!,1)", ["#REF!", 1]],
  ["SUMIF(RANDARRAY(0),1,REDUCE(1,{100},RANDBETWEEN)/0)", ["#DIV/0!", 1]],
  ['SUMIF(RANDARRAY(0)+INDIRECT("foo"),1,#REF!)', ["#REF!", 0]],
  ["SUMIF(IF(SUM(A1:A2)*0+RAND()<0.5,NA(),RANDARRAY(0)),1,#REF!)", ["#REF!", 0]],
  ["SUMIF(IF(RAND()<2,A1:A2),1,#REF!)", ["#REF!", 0]],
  ["SUMIF(LET(x,RANDARRAY(0),x),1,#REF!)", ["#REF!", 0]],
  ["OFFSET(RANDARRAY(0),0,0)", ["#VALUE!", 0]],
  ["ANCHORARRAY(RANDARRAY(0))", ["#VALUE!", 0]],
  ["SUMIF(OFFSET(RANDARRAY(0),0,0),1,#REF!)", ["#VALUE!", 0]],
  ["COUNTBLANK(A1:OFFSET(RANDARRAY(0),0,0))", ["#VALUE!", 0]],
  ["ISREF(OFFSET(XLOOKUP(1,A1:A3,B1:B3,RAND()),0,0))", [true, 0]],
  ['CELL("address",OFFSET(XLOOKUP(1,A1:A3,B1:B3,RAND()),0,0))', ["$B$1", 0]],
];

describe("a call outside the rule reads as on main", () => {
  AS_ON_MAIN.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), expected));
  });
});

/** What `formula` answers in a workbook defining `name` as `refersTo`, RAND answering SCRIPT, and the draws it took. */
const measuredWithName = (formula: string, name: string, refersTo: string): [unknown, number] => {
  const sheets = [{ name: "S", data: [[{ v: `=${formula}` }]], names: [{ name, refersTo }] }];
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => cellAt(new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data ?? [], 0, 0));
  return [answered, draws];
};

describe("a formula written with a defined name reads as on main", () => {
  const cases: readonly (readonly [string, string, string])[] = [
    ["SUMIF(MyTable,1,#REF!)", "MyTable", "=RANDARRAY(0)"],
    ["SUMIF(RANDARRAY(MyTable),1,#REF!)", "MyTable", "=0"],
    ["SUMIF(MyTable(0),1,#REF!)", "MyTable", "=LAMBDA(n,RANDARRAY(n))"],
  ];
  cases.forEach(([formula, name, refersTo]) => {
    it(`${formula} with ${name} ${refersTo}`, () => assert.deepEqual(measuredWithName(formula, name, refersTo), ["#REF!", 0]));
  });
  it("a name the formula does not write leaves it read in written order", () => {
    assert.deepEqual(measuredWithName("SUMIF(RANDARRAY(0),1,#REF!)", "Unused", "=1"), ["#CALC!", 1]);
  });
});

describe("a call with no later range error reads its drawn table as before", () => {
  const cases: readonly (readonly [string, readonly [unknown, number]])[] = [
    ['SUMIF(RANDARRAY(2),">0")', [1.3298821630887687, 1]],
    ['SUMIFS(RANDARRAY(2),RANDARRAY(2),">0")', [1.3298821630887687, 2]],
    ['ROWS(RANDARRAY(2))&"|"&RAND()', ["2|0.3", 2]],
    ['SUMIF(RANDARRAY(2),">0")&"|"&RAND()', ["1.32988216308877|0.3", 2]],
    ["ROWS(RANDARRAY(-1))", ["#VALUE!", 1]],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), expected));
  });
});

/** A trailing RANDBETWEEN's answer, which follows the cell's stream: it moves when anything before it takes a draw. */
const LATER_IN_STREAM = '&"|"&RANDBETWEEN(1,1000000)';

describe("seeded draws are tables decided ahead, as on main, and take nothing from the stream", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["SUMIF(SAMPLE(A1:A3,4,7),1,#REF!)", "#NUM!"],
    ["SUMIF(LHS(1,3,7),1,#REF!)", "#REF!"],
  ];
  const untouched = measured(`IFERROR(NA(),0)${LATER_IN_STREAM}`);
  cases.forEach(([formula, expected]) => {
    it(formula, () => {
      assert.deepEqual(measured(formula), [expected, 0]);
      assert.deepEqual(measured(`IFERROR(${formula},0)${LATER_IN_STREAM}`), untouched);
    });
  });
  it("the stream check sees a draw taken before it", () => {
    assert.notDeepEqual(measured(`IFERROR(SAMPLE(A1:A3,4),0)${LATER_IN_STREAM}`), untouched);
  });
});

const SAMPLERS = ["SAMPLE", "LHS", "RANDOM.DRAW"];

/** `measured`, with how many draws the samplers took from the cell's stream themselves: every function is wrapped, and
 *  each call's own draws are its stream advance less its nested calls', so an argument's draws are not the sampler's. */
function measuredWithSamples(formula: string): [unknown, number, number] {
  const originals = functionRegistry.getAllFunctions();
  const sampled = { count: 0 };
  const nested: number[] = [];
  const counted = (definition: FunctionDefinition): FunctionDefinition => ({
    ...definition,
    handler: (args, context) => {
      const before = randomCallsMade(context.currentCell);
      nested.push(0);
      try {
        return definition.handler(args, context);
      } finally {
        const advance = randomCallsMade(context.currentCell) - before;
        const own = advance - (nested.pop() ?? 0);
        if (SAMPLERS.includes(definition.name)) sampled.count += own;
        if (nested.length > 0) nested[nested.length - 1] = (nested.at(-1) ?? 0) + advance;
      }
    },
  });
  originals.forEach((definition) => functionRegistry.register(counted(definition)));
  try {
    return [...measured(formula), sampled.count];
  } finally {
    originals.forEach((definition) => functionRegistry.register(definition));
  }
}

describe("an unseeded sampler's table before a later range error answers as bound by LET", () => {
  const cases: readonly (readonly [string, readonly [unknown, number, number]])[] = [
    ["IF(FALSE,LHS(1,3),SEQUENCE(-1))", ["#VALUE!", 0, 0]],
    ["IF(FALSE,SAMPLE({1;2;3},2),SEQUENCE(-1))", ["#VALUE!", 0, 0]],
    ['IF(FALSE,RANDOM.DRAW("normal",{0,1},3),SEQUENCE(-1))', ["#VALUE!", 0, 0]],
    ["SAMPLE({1;2;3},4)", ["#NUM!", 0, 1]],
    ["SAMPLE({1;2;3},4)/0", ["#NUM!", 0, 1]],
    ["LHS(1,3)", ["#REF!", 0, 1]],
    ["LHS(1,3,)", ["#REF!", 0, 1]],
    ['RANDOM.DRAW("normal",{0,1},0)', ["#NUM!", 0, 0]],
    ["SAMPLE({1;2;3},2)+RANDARRAY(2)", ["#REF!", 1, 1]],
    ["IF(RAND()<0.5,NA(),LHS(1,2))", ["#N/A", 1, 0]],
    ["SAMPLE(LHS(1,2),1)", ["#REF!", 0, 2]],
    ["LHS(1,RANDBETWEEN(0,0))", ["#NUM!", 1, 0]],
    ["SAMPLE(RANDARRAY(2),1)", ["#REF!", 1, 1]],
  ];
  cases.forEach(([table, expected]) => {
    it(`SUMIF(${table},1,#REF!) and XLOOKUP(1,${table},#REF!)`, () => {
      assert.deepEqual(measuredWithSamples(`SUMIF(${table},1,#REF!)`), expected);
      assert.deepEqual(measuredWithSamples(`LET(d,${table},SUMIF(d,1,#REF!))`), expected);
      assert.deepEqual(measuredWithSamples(`XLOOKUP(1,${table},#REF!)`), expected);
      assert.deepEqual(measuredWithSamples(`LET(d,${table},XLOOKUP(1,d,#REF!))`), expected);
    });
  });
  it("a sampler after an earlier table's error is not read, as a later drawn table is not", () => {
    ["LHS(1,2)", "SAMPLE({1;2},1)", 'RANDOM.DRAW("normal",{0,1},2)'].forEach((sampler) =>
      assert.deepEqual(measuredWithSamples(`SUMIFS(IF(RANDBETWEEN(1,100)<50,RANDARRAY(0),NA()),${sampler},1,#REF!,1)`), ["#CALC!", 2, 0]),
    );
  });
  it("a seeded sampler, or one a LET in the table binds, is still left to the call", () => {
    assert.deepEqual(measuredWithSamples("SUMIF(LHS(1,3,7),1,#REF!)"), ["#REF!", 0, 0]);
    assert.deepEqual(measuredWithSamples("SUMIF(LHS(1,2)+SAMPLE({1;2},3,7),1,#REF!)"), ["#REF!", 0, 0]);
    assert.deepEqual(measuredWithSamples("SUMIF(LET(SAMPLE,1,LHS(1,2)),1,#REF!)"), ["#REF!", 0, 0]);
  });
});

describe("isDrawnTable over samplers", () => {
  const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
  it("admits a sampler drawing from the stream unseeded where it is written", () => {
    ["LHS(1,3)", "LHS(1,3,)", "SAMPLE({1;2;3},2)", 'RANDOM.DRAW("normal",{0,1},3)', "IF(FALSE,LHS(1,3),SEQUENCE(-1))", "RANDARRAY(2)+LHS(1,2)"].forEach(
      (text) => assert.equal(isDrawnTable(text, isBuiltIn), true, text),
    );
  });
  it("refuses a seeded sampler, one a LET binds, one in a call refused for its count, and a sampler handed by name", () => {
    [
      "LHS(1,3,7)",
      "RANDARRAY(2)+SAMPLE({1;2},1,7)",
      "LHS(1,2)+SAMPLE({1;2},3,7)",
      "SAMPLE({1;2},3,7)+LHS(1,2)",
      "LET(SAMPLE,1,LHS(1,2))",
      "LHS(1,2,3,4,5,6)",
      "REDUCE(1,{2},LHS)",
      "SAMPLE(A1:A3,2)",
    ].forEach((text) => assert.equal(isDrawnTable(text, isBuiltIn), false, text));
  });
});
