// TREND at one new x and GLM's trials as one value calculate each argument once: the table an argument was read as
// answers its reading as one value or as values, so a draw is taken once and the answer is the first draw's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** x in A, an outcome in B, a second x in C; the formula in D1. */
const ROWS: readonly (readonly number[])[] = [
  [1, 0, 1],
  [2, 1, 1],
  [3, 1, 2],
  [4, 0, 2],
  [5, 1, 3],
  [6, 1, 3],
];

/** What `formula` answers in D1 beside the rows. */
function answer(formula: string): CellValue {
  const data = ROWS.map((row, r) => [...row, ...(r === 0 ? [formula] : [])].map((v) => ({ v })));
  return new SpreadsheetEngine().calculate({ name: "S", data }).data[0]?.[3] ?? null;
}

/** How many times `counted`'s handler runs while `formula` is calculated in D1. */
function calls(counted: string, formula: string): number {
  const definition = functionRegistry.get(counted);
  assert.ok(definition);
  const made = { count: 0 };
  functionRegistry.register({
    ...definition,
    handler: (args, context) => {
      made.count += 1;
      return definition.handler(args, context);
    },
  });
  try {
    answer(formula);
    return made.count;
  } finally {
    functionRegistry.register(definition);
  }
}

describe("each argument calculated once", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["RAND", "=TREND(A1:A6,C1:C6,RAND())"],
    ["RAND", "=TREND(A1:A6,C1:C6,RAND()+0)"],
    ["RAND", "=TREND(A1:A6,C1:C6,(RAND()))"],
    ["RAND", "=TREND(A1:A6,C1:C6,LET(x,RAND(),x))"],
    ["RANDARRAY", "=TREND(A1:A6,C1:C6,RANDARRAY(1,1))"],
    ["SEQUENCE", "=TREND(A1:A6,C1:C6,SEQUENCE(1))"],
    ["SEQUENCE", "=TREND(SEQUENCE(6),C1:C6,2)"],
    ["SEQUENCE", "=TREND(A1:A6,SEQUENCE(6),2)"],
    ["RANDARRAY", "=TREND(RANDARRAY(6),C1:C6,2)"],
    ["RANDBETWEEN", '=GLM(B1:B6,C1:C6,"binomial",,,,,RANDBETWEEN(3,3))'],
    ["RANDBETWEEN", '=GLM(B1:B6,C1:C6,"binomial",,,,,IF(RANDBETWEEN(1,2)>0,3))'],
    ["RANDARRAY", '=GLM(B1:B6,C1:C6,"binomial",,,,,RANDARRAY(1,1,3,3,TRUE))'],
    ["SEQUENCE", '=GLM(B1:B6,C1:C6,"binomial",,,,,SEQUENCE(1)+2)'],
    ["RANDARRAY", "=TREND(A1:A6,C1:C6,RANDARRAY(1,1)>0)"],
    ["RAND", "=TREND(A1:A6,C1:C6,SORT(RAND()>0))"],
    ["RAND", '=TREND(A1:A6,C1:C6,HSTACK(RAND()&""))'],
    ["RAND", "=TREND(A1:A6,C1:C6,SORT(RAND()/0))"],
  ];
  cases.forEach(([counted, formula]) => {
    it(`${counted} in ${formula}`, () => assert.equal(calls(counted, formula), 1));
  });
});

describe("a drawn number answers as one bound by LET, and later draws follow it", () => {
  const cases: readonly (readonly [string, string])[] = [
    ['=TREND(A1:A6,C1:C6,RAND())&"|"&RAND()', '=LET(d,RAND(),TREND(A1:A6,C1:C6,d))&"|"&RAND()'],
    ['=TREND(RANDARRAY(6),C1:C6,2)&"|"&RAND()', '=LET(y,RANDARRAY(6),TREND(y,C1:C6,2))&"|"&RAND()'],
    [
      '=INDEX(GLM(B1:B6,C1:C6,"binomial",,,,,RANDBETWEEN(3,5)),2,2)&"|"&RAND()',
      '=LET(t,RANDBETWEEN(3,5),INDEX(GLM(B1:B6,C1:C6,"binomial",,,,,t),2,2))&"|"&RAND()',
    ],
  ];
  cases.forEach(([formula, bound]) => {
    it(formula, () => assert.equal(answer(formula), answer(bound)));
  });
});

// Recorded on main (2916334b).
describe("one value read as before", () => {
  const cases: readonly (readonly [string, CellValue])[] = [
    ['=TREND(A1:A6,C1:C6,"3")', 5.5],
    ['=TREND(A1:A6,C1:C6,"x")', "#VALUE!"],
    ["=TREND(A1:A6,C1:C6,TRUE)", 1.5],
    ["=TREND(A1:A6,C1:C6,1/0)", "#VALUE!"],
    ["=TREND(A1:A6,C1:C6,{2})", 3.5],
    ["=TREND(SEQUENCE(6)-1,C1:C6,2)", 2.5],
    ['=INDEX(GLM(B1:B6,C1:C6,"binomial",,,,,"x"),2,2)', "#VALUE!"],
    ['=INDEX(GLM(B1:B6,C1:C6,"binomial",,,,,""),2,2)', "#VALUE!"],
    ['=INDEX(GLM(B1:B6,C1:C6,"binomial",,,,,E1),2,2)', "#NUM!"],
    ["=TREND(2,,2)", "#VALUE!"],
    ["=TREND(LAMBDA(x,x)(2),,2)", "#VALUE!"],
    ["=TREND(A1,2,2)", "#REF!"],
    ["=TREND(2,A1,2)", "#REF!"],
    ["=TREND(A1:A6,C1:C6,SORT(1/0))", "#DIV/0!"],
    ["=TREND(A1:A6,C1:C6,SORT(Missing!A1))", "#REF!"],
    ["=TREND(A1:A6,C1:C6,SORT(BOGUS()))", "#NAME?"],
    ["=TREND(A1:A6,C1:C6,SORT({#DIV/0!}))", "#VALUE!"],
    ["=TREND(A1:A6,C1:C6,BOGUS())", "#VALUE!"],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.equal(answer(formula), expected));
  });
});
