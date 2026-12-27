// XLOOKUP and XMATCH search a one-value lookup array the evaluator read ahead for its error as that value, so a
// Database call or a chart there, which the evaluator keeps no value for, is calculated once, its draws included.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { calculatedOnce } from "../../src/engine/computedRangeReads.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1:A3 hold 1, 2, 3 and A4 is blank; B1:B4 hold 10, 20, 30, 40.
const STORED_ROWS = [
  [{ v: 1 }, { v: 10 }],
  [{ v: 2 }, { v: 20 }],
  [{ v: 3 }, { v: 30 }],
  [{ v: null }, { v: 40 }],
];

/** What each formula answers, one per row below the stored rows of sheet S. */
function answersOnS(formulas: readonly string[]): CellValue[] {
  const data = [...STORED_ROWS, ...formulas.map((formula) => [{ v: formula }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return formulas.map((_, row) => sheet?.data[STORED_ROWS.length + row]?.[0] ?? null);
}

/** What `formula` answers on S and how many times `name` is called while it is calculated. */
function answerAndCalls(name: string, formula: string): { answer: CellValue; calls: number } {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    return { answer: answersOnS([formula])[0] ?? null, calls: calls.length };
  } finally {
    functionRegistry.register(definition);
  }
}

// What main answers where the lookup array is written again as the return array: each place calculates its own.
const DUPLICATE_ON_MAIN = { answer: "#N/A", calls: 3 };

describe("a one-value lookup array that is a Database call or a chart", () => {
  it("is calculated once and searched as its value (the issue's rows)", () => {
    assert.deepEqual(answerAndCalls("DSUM", "=XLOOKUP(2,DSUM(A1:B2,1,A1:A2),B4,99)"), { answer: 40, calls: 1 });
    assert.deepEqual(answerAndCalls("DSUM", "=XLOOKUP(1,DSUM(A1:B2,1,A1:A2),B4,99)"), { answer: 99, calls: 1 });
    assert.deepEqual(answerAndCalls("DSUM", "=XMATCH(2,DSUM(A1:B2,1,A1:A2))"), { answer: 1, calls: 1 });
    assert.deepEqual(answerAndCalls("SPARKLINE", "=XMATCH(1,SPARKLINE(B1:B2))"), { answer: "#N/A", calls: 1 });
    assert.deepEqual(answerAndCalls("DSUM", "=SUM(XLOOKUP(2,DSUM(A1:B2,1,A1:A2),B4,99))"), { answer: 40, calls: 1 });
  });

  it("is calculated once beside a text that spells it, and as often as written where written twice", () => {
    assert.deepEqual(answerAndCalls("DSUM", '=XLOOKUP(2,DSUM(A1:B2,1,A1:A2),B4,"DSUM(A1:B2,1,A1:A2)")'), { answer: 40, calls: 1 });
    assert.deepEqual(answerAndCalls("DSUM", "=XLOOKUP(2,DSUM(A1:B2,1,A1:A2),DSUM(A1:B2,1,A1:A2))"), DUPLICATE_ON_MAIN);
    assert.deepEqual(answerAndCalls("DSUM", '=XLOOKUP(2,DSUM(A1:B2,"1",A1:A2),B4,DSUM(A1:B2,"2",A1:A2))'), { answer: 40, calls: 1 });
  });

  it("answers its error, calculated once", () => {
    assert.deepEqual(answerAndCalls("DSUM", "=XMATCH(2,DSUM(A1:B2,1,A9:A9))"), { answer: "#VALUE!", calls: 1 });
  });

  it("draws a criteria cell's draws once, the answer from them, so a later draw is the next one", () => {
    // n, v and a computed criterion over each row; the criterion draws once per row, and C2 once for itself.
    const rows = [
      ["n", "v", "c"],
      [1, 10, "=RAND()<0.7"],
      [2, 20, null],
      [3, 30, null],
    ];
    const data = rows.map((row, at) => [...row, at === 0 ? '=XMATCH(50,DSUM(A1:B4,2,C1:C2))&"|"&RAND()' : null].map((v) => ({ v })));
    const { answer, draws } = withScriptedDraws(
      [0.5, 0.9, 0.1, 0.2, 0.3],
      () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[3],
    );
    assert.deepEqual({ answer, draws }, { answer: "1|0.3", draws: 5 });
  });

  it("draws once beside a fallback whose name ends in the call's", () => {
    const rows = [
      ["n", "v", "c"],
      [1, 10, "=RAND()<0.7"],
      [2, 20, null],
      [3, 30, null],
    ];
    const fallback = (name: string) => `LET(${name},LAMBDA(db,field,criteria,7),${name}(A1:B4,2,C1:C2))`;
    const answerFor = (name: string) => {
      const data = rows.map((row, at) => [...row, at === 0 ? `=XLOOKUP(50,DSUM(A1:B4,2,C1:C2),B4,${fallback(name)})` : null].map((v) => ({ v })));
      return withScriptedDraws([0.5, 0.9, 0.1, 0.2], () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[3]);
    };
    assert.deepEqual(answerFor("myDSUM"), answerFor("myTotal"));
    assert.deepEqual(answerFor("myTotal"), { answer: 30, draws: 4 });
  });

  it("draws once beside a fallback that continues the lookup array's last number", () => {
    const rows = [
      ["n", "v", "c"],
      [1, 10, "=RAND()<0.7"],
      [2, 20, null],
      [3, 30, null],
    ];
    const answerFor = (fallback: string) => {
      const formula = `=XLOOKUP(51,DSUM(A1:B4,2,C1:C2)+1,B4,${fallback})`;
      const data = rows.map((row, at) => [...row, at === 0 ? formula : null].map((v) => ({ v })));
      return withScriptedDraws([0.5, 0.9, 0.1, 0.2], () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[3]);
    };
    assert.deepEqual(answerFor("DSUM(A1:B4,2,C1:C2)+10"), { answer: 30, draws: 4 });
    assert.deepEqual(answerFor("DSUM(A1:B4,2,C1:C2)+9"), { answer: 30, draws: 4 });
  });
});

describe("a one-value lookup array the evaluator keeps", () => {
  it("returns a kept one-value return array as before beside text spelling it", () => {
    assert.deepEqual(answersOnS(['=XLOOKUP(1,A1,LEFT("ab"),LEFT("cd"))', '=XLOOKUP(1,A1,SUM(B1),"SUM(B1)")']), ["a", "#N/A"]);
  });

  it("answers as before", () => {
    assert.deepEqual(answersOnS(["=XMATCH(10,SUM(B1))", "=XLOOKUP(2,A2+0,B1,99)", "=XMATCH(3,3)", "=XMATCH(4,A4+0)"]), [1, 10, 1, "#N/A"]);
  });
});

describe("calculatedOnce", () => {
  it("counts a copy written outside a text literal", () => {
    assert.equal(calculatedOnce(["2", "DSUM(A,1)", "B4"], "DSUM(A,1)"), true);
    assert.equal(calculatedOnce(["2", "DSUM(A,1)", "DSUM(A,1)"], "DSUM(A,1)"), false);
    assert.equal(calculatedOnce(["2", "DSUM(A,1)", "SUM(DSUM(A,1))"], "DSUM(A,1)"), false);
    assert.equal(calculatedOnce(['DSUM(A,"x")', 'DSUM(A,"x")'], 'DSUM(A,"x")'), false);
  });

  it("passes over a copy inside a text literal and a call that differs only inside one", () => {
    assert.equal(calculatedOnce(["DSUM(A,1)", '"DSUM(A,1)"'], "DSUM(A,1)"), true);
    assert.equal(calculatedOnce(['DSUM(A,"1")', 'DSUM(A,"2")'], 'DSUM(A,"1")'), true);
    assert.equal(calculatedOnce(["DSUM(A,1)", "myDSUM(A,1)"], "DSUM(A,1)"), true);
    assert.equal(calculatedOnce(["DSUM(A,1)+1", "DSUM(A,1)+10"], "DSUM(A,1)+1"), true);
    assert.equal(calculatedOnce(["DSUM(A,1)+1", "2*DSUM(A,1)+1"], "DSUM(A,1)+1"), false);
    assert.equal(calculatedOnce(["2", "B4"], "DSUM(A,1)"), false);
    assert.equal(calculatedOnce([], ""), false);
  });
});
