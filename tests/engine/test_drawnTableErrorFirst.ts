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

describe("arguments before a later range error are read in written order", () => {
  const cases: readonly (readonly [string, string, readonly [unknown, number]])[] = [
    ["XLOOKUP(RAND(),RANDARRAY(0),#REF!)", "LET(k,RAND(),d,RANDARRAY(0),XLOOKUP(k,d,#REF!))", ["#CALC!", 2]],
    ["SUMIFS(RANDARRAY(2),RANDARRAY(0),1,#REF!,1)", "LET(a,RANDARRAY(2),b,RANDARRAY(0),SUMIFS(a,b,1,#REF!,1))", ["#CALC!", 2]],
    ["SUMIF(IF(RAND()<2,A1:A2),1,#REF!)", "LET(d,IF(RAND()<2,A1:A2),SUMIF(d,1,#REF!))", ["#REF!", 1]],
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

describe("seeded draws are tables decided ahead, as on main", () => {
  const cases: readonly (readonly [string, unknown])[] = [
    ["SUMIF(SAMPLE(A1:A3,4,7),1,#REF!)", "#NUM!"],
    ["OFFSET(SAMPLE(A1:A3,4,7),0,0)", "#NUM!"],
    ["SUMIF(LHS(1,3,7),1,#REF!)", "#REF!"],
    ["OFFSET(LHS(1,3,7),0,0)", "#VALUE!"],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), [expected, 0]));
  });
});
