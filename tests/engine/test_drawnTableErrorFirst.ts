// A drawn table at a range place is read before a later range place's error answers, as the same table bound by LET
// is: its own error answers first, and it draws in its written turn. With no later error the call reads it as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** Each call written around a drawn table `d`, and the same call with `d` bound by LET. */
const AROUND: readonly ((d: string) => string)[] = [
  (d) => `SUMIF(${d},1,#REF!)`,
  (d) => `XLOOKUP(1,${d},#REF!)`,
  (d) => `OFFSET(${d},0,0)`,
  (d) => `ANCHORARRAY(${d})`,
  (d) => `SUM(OFFSET(${d},0,0))`,
  (d) => `SUMIF(OFFSET(${d},0,0),1,#REF!)`,
];

/** Each drawn table, and what each call AROUND it answers and draws. */
const TABLES: readonly (readonly [string, readonly (readonly [unknown, number])[]])[] = [
  [
    "RANDARRAY(2)",
    [
      ["#REF!", 1],
      ["#REF!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
    ],
  ],
  [
    "RANDARRAY(2)/0",
    [
      ["#REF!", 1],
      ["#REF!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
    ],
  ],
  [
    "RANDARRAY(-1)",
    [
      ["#VALUE!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
      ["#VALUE!", 1],
    ],
  ],
  [
    "RANDARRAY(0)",
    [
      ["#CALC!", 1],
      ["#CALC!", 1],
      ["#CALC!", 1],
      ["#CALC!", 1],
      ["#CALC!", 1],
      ["#CALC!", 1],
    ],
  ],
  [
    "IF(RAND()<2,RANDARRAY(0))",
    [
      ["#CALC!", 2],
      ["#CALC!", 2],
      ["#CALC!", 2],
      ["#CALC!", 2],
      ["#CALC!", 2],
      ["#CALC!", 2],
    ],
  ],
];

describe("a drawn table answers its own error before a later one, as bound by LET", () => {
  TABLES.forEach(([table, expected]) => {
    AROUND.forEach((call, at) => {
      const written = call(table);
      it(written, () => {
        assert.deepEqual(measured(written), expected[at]);
        assert.deepEqual(measured(`LET(d,${table},${call("d")})`), expected[at]);
      });
    });
  });
});

describe("arguments before a later range error are read in written order, as bound by LET", () => {
  const cases: readonly (readonly [string, string, readonly [unknown, number]])[] = [
    ["XLOOKUP(RAND(),RANDARRAY(0),#REF!)", "LET(k,RAND(),d,RANDARRAY(0),XLOOKUP(k,d,#REF!))", ["#CALC!", 2]],
    // The key draws first: drawn second, the table would take 0.3 and choose NA().
    ["XLOOKUP(RAND(),IF(RAND()<0.5,NA(),RANDARRAY(0)),#REF!)", "LET(k,RAND(),d,IF(RAND()<0.5,NA(),RANDARRAY(0)),XLOOKUP(k,d,#REF!))", ["#CALC!", 3]],
    ["SUMIFS(RANDARRAY(2),RANDARRAY(0),1,#REF!,1)", "LET(a,RANDARRAY(2),b,RANDARRAY(0),SUMIFS(a,b,1,#REF!,1))", ["#CALC!", 2]],
    ["ROWS(OFFSET(RANDARRAY(0),0,0))", "LET(d,RANDARRAY(0),ROWS(OFFSET(d,0,0)))", ["#CALC!", 1]],
  ];
  cases.forEach(([written, bound, expected]) => {
    it(written, () => {
      assert.deepEqual(measured(written), expected);
      assert.deepEqual(measured(bound), expected);
    });
  });
  it("a later drawn table is not read once an earlier one is an error", () => {
    assert.deepEqual(measured("SUMIFS(RANDARRAY(0),RANDARRAY(2),1,#REF!,1)"), ["#CALC!", 1]);
  });
  it("an earlier error read as one value answers first, and the table is not drawn", () => {
    assert.deepEqual(measured("XLOOKUP(NA(),RANDARRAY(0),#REF!)"), ["#N/A", 0]);
  });
});

describe("any text that draws and writes no cell, range, sheet or name is a drawn table, as bound by LET", () => {
  const cases: readonly (readonly [string, readonly [unknown, number]])[] = [
    ["IF(RAND()<2,TRIMRANGE(RANDARRAY(0)))", ["#CALC!", 2]],
    ["IF(RAND()<2,ANCHORARRAY(RANDARRAY(0)))", ["#CALC!", 2]],
    ["INDEX(RANDARRAY(0),1)", ["#CALC!", 1]],
    ["IF(RAND()<2,RANDARRAY(0))+1", ["#CALC!", 2]],
    ["IFERROR(RANDARRAY(0),RANDARRAY(2))", ["#REF!", 2]],
  ];
  cases.forEach(([table, expected]) => {
    it(table, () => {
      assert.deepEqual(measured(`SUMIF(${table},1,#REF!)`), expected);
      assert.deepEqual(measured(`LET(d,${table},SUMIF(d,1,#REF!))`), expected);
    });
  });
  it("OFFSET's base too", () => {
    assert.deepEqual(measured("OFFSET(IF(RAND()<2,ANCHORARRAY(RANDARRAY(0))),0,0)"), ["#CALC!", 2]);
  });
});

describe("a drawing text that writes a cell, range, sheet or name, or calls INDIRECT, LET or LAMBDA, keeps main's reading", () => {
  const picked = "OFFSET(XLOOKUP(1,A1:A3,B1:B3,RAND()),0,0)";
  const chosen = "IF(SUM(A1:A2)*0+RAND()<0.5,NA(),RANDARRAY(0))";
  const cases: readonly (readonly [string, readonly [unknown, number]])[] = [
    [`ISREF(${picked})`, [true, 0]],
    [`ROW(${picked})`, [1, 0]],
    [`CELL("address",${picked})`, ["$B$1", 0]],
    [`AREAS(${picked})`, [1, 0]],
    [`SUMIF(${chosen},1,#REF!)`, ["#REF!", 0]],
    [`OFFSET(${chosen},0,0)`, ["#VALUE!", 1]],
    ["SUMIF(IF(RAND()<2,A1:A2),1,#REF!)", ["#REF!", 0]],
    ['SUMIF(INDIRECT(IF(RAND()<2,"A1")),1,#REF!)', ["#REF!", 0]],
    ["SUMIF(LET(x,RANDARRAY(0),x),1,#REF!)", ["#REF!", 0]],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), expected));
  });
});

describe("a call with no later range error reads its drawn table as before", () => {
  const cases: readonly (readonly [string, readonly [unknown, number]])[] = [
    ['ROWS(RANDARRAY(2))&"|"&RAND()', ["2|0.3", 2]],
    ['SUMIF(RANDARRAY(2),">0")&"|"&RAND()', ["1.32988216308877|0.3", 2]],
    ["ROWS(RANDARRAY(-1))", ["#VALUE!", 1]],
    ["OFFSET(IF(RAND()<2,A1:A2),0,0)", [1, 1]],
    ["SUM(OFFSET(IF(RAND()<2,A1:A2),0,0))", [12, 1]],
    ["ANCHORARRAY(IF(RAND()<2,A1:A2))", ["#REF!", 1]],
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
    ["OFFSET(SAMPLE(A1:A3,4,7),0,0)", "#NUM!"],
    ["SUMIF(LHS(1,3,7),1,#REF!)", "#REF!"],
    ["OFFSET(LHS(1,3,7),0,0)", "#VALUE!"],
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

describe("a later OFFSET or ANCHORARRAY over a drawn table is an error position, read in its written turn", () => {
  const chosen = "IF(RAND()<0.5,NA(),RANDARRAY(2))";
  const cases: readonly (readonly [string, string, readonly [unknown, number]])[] = [
    [`SUMIF(${chosen},1,OFFSET(${chosen},0,0))`, `LET(d,${chosen},SUMIF(d,1,OFFSET(${chosen},0,0)))`, ["#N/A", 1]],
    ["SUMIF(RANDARRAY(0),1,OFFSET(RANDARRAY(0),0,0))", "LET(d,RANDARRAY(0),SUMIF(d,1,OFFSET(RANDARRAY(0),0,0)))", ["#CALC!", 1]],
    ["XLOOKUP(1,RANDARRAY(0),OFFSET(RANDARRAY(0),0,0))", "LET(d,RANDARRAY(0),XLOOKUP(1,d,OFFSET(RANDARRAY(0),0,0)))", ["#CALC!", 1]],
    ["SUMIF(RANDARRAY(0),1,ANCHORARRAY(RANDARRAY(0)))", "LET(d,RANDARRAY(0),SUMIF(d,1,ANCHORARRAY(RANDARRAY(0))))", ["#CALC!", 1]],
    ["SUMIF(RANDARRAY(2),1,OFFSET(RANDARRAY(0),0,0))", "LET(d,RANDARRAY(2),SUMIF(d,1,OFFSET(RANDARRAY(0),0,0)))", ["#CALC!", 2]],
    ['SUMIF(RANDARRAY(2),">0",OFFSET(RANDARRAY(2),0,0))', 'LET(d,RANDARRAY(2),SUMIF(d,">0",OFFSET(RANDARRAY(2),0,0)))', ["#VALUE!", 2]],
  ];
  cases.forEach(([written, bound, expected]) => {
    it(written, () => {
      assert.deepEqual(measured(written), expected);
      assert.deepEqual(measured(bound), expected);
    });
  });
});

describe("a draw handed by name, a written error, or an OFFSET of the wrong arity keeps main's reading", () => {
  const handed = "REDUCE(1,{100},RANDBETWEEN)";
  const cases: readonly (readonly [string, readonly [unknown, number]])[] = [
    [`OFFSET(${handed},0,0)`, ["#VALUE!", 1]],
    [`ANCHORARRAY(${handed})`, ["#VALUE!", 1]],
    [`SUM(OFFSET(${handed},0,0))`, ["#VALUE!", 1]],
    [`ISREF(OFFSET(${handed},0,0))`, [false, 1]],
    ["OFFSET(MAP({1;2},{3;4},RANDBETWEEN),0,0)", ["#VALUE!", 2]],
    [`SUMIFS(RANDARRAY(0),${handed},1,#REF!,1)`, ["#REF!", 1]],
    [`SUMIF(RANDARRAY(0),1,${handed}/0)`, ["#DIV/0!", 1]],
    ['SUMIF(RANDARRAY(0)+INDIRECT("foo"),1,#REF!)', ["#REF!", 0]],
    ["OFFSET(RANDARRAY(0)+OFFSET(A1,-1,0),0,0)", ["#VALUE!", 0]],
    ['ANCHORARRAY(RANDARRAY(0)+INDIRECT("foo"))', ["#VALUE!", 0]],
    ["OFFSET(RANDARRAY(0),0)", ["#VALUE!", 0]],
    ["OFFSET(RANDARRAY(0),0,0,1,1,1)", ["#VALUE!", 0]],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), expected));
  });
});
