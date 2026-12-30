// XLOOKUP and XMATCH search a one-value lookup array the evaluator read ahead for its error as that value, so a
// Database call or a chart there, which the evaluator keeps no value for, is calculated once, its draws included.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { readAheadTableIn, type RangePlaceRead } from "../../src/engine/computedRangeReads.ts";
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

/** What `run` answers and how many times `name` is called while it runs. */
function withCalls<T>(name: string, run: () => T): { answer: T; calls: number } {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    return { answer: run(), calls: calls.length };
  } finally {
    functionRegistry.register(definition);
  }
}

/** What `formula` answers on S and how many times `name` is called while it is calculated. */
const answerAndCalls = (name: string, formula: string) => withCalls(name, () => answersOnS([formula])[0] ?? null);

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
});

// n, v and a computed criterion over each row; the criterion draws once per row, and C2 once for itself.
const DRAWING_ROWS = [
  ["n", "v", "c"],
  [1, 10, "=RAND()<0.7"],
  [2, 20, null],
  [3, 30, null],
];
const DRAWN_DSUM = "DSUM(A1:B4,2,C1:C2)";
// Other!A2 holds 7, for a fallback reading another sheet.
const OTHER_SHEET = { name: "Other", data: [[{ v: null }], [{ v: 7 }]] };

/** What `formula` in D1 beside the drawing rows answers, how many draws it takes from `script`, and its DSUM calls. */
function drawnAnswer(formula: string, script: readonly number[]): { answer: CellValue; draws: number; calls: number } {
  const data = DRAWING_ROWS.map((row, at) => [...row, at === 0 ? formula : null].map((v) => ({ v })));
  const sheet = () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }, OTHER_SHEET])[0]?.data[0]?.[3] ?? null;
  const { answer, calls } = withCalls("DSUM", () => withScriptedDraws(script, sheet));
  return { ...answer, calls };
}

const DRAWS = [0.5, 0.9, 0.1, 0.2, 0.3, 0.9, 0.9, 0.9, 0.9, 0.9];

describe("a drawing Database call as the lookup array", () => {
  it("draws a criteria cell's draws once, the answer from them, so a later draw is the next one", () => {
    assert.deepEqual(drawnAnswer(`=XMATCH(50,${DRAWN_DSUM})&"|"&RAND()`, DRAWS), { answer: "1|0.3", draws: 5, calls: 1 });
  });

  it("is calculated once whatever an unused fallback spells, a copy of it included", () => {
    const once = { answer: 30, draws: 4, calls: 1 };
    const fallbacks = ['"missing"', `"a""${DRAWN_DSUM}"`, `LET(myDSUM,LAMBDA(db,field,criteria,7),myDSUM(A1:B4,2,C1:C2))`, `${DRAWN_DSUM}+10`];
    fallbacks.forEach((fallback) => assert.deepEqual(drawnAnswer(`=XLOOKUP(51,${DRAWN_DSUM}+1,B4,${fallback})`, DRAWS), once, fallback));
    ["Other!A2", "Other!A3"].forEach((cell) => assert.deepEqual(drawnAnswer(`=XLOOKUP(51,A2+${DRAWN_DSUM},B4,${cell}+${DRAWN_DSUM})`, DRAWS), once, cell));
  });

  it("is calculated once more for each other place it is written in, and as on main where written alike as another argument", () => {
    assert.deepEqual(drawnAnswer(`=XLOOKUP(50,${DRAWN_DSUM},LEN("a""b")+${DRAWN_DSUM},99)`, DRAWS), { answer: "#N/A", draws: 7, calls: 2 });
    assert.deepEqual(drawnAnswer(`=XLOOKUP(50,${DRAWN_DSUM},${DRAWN_DSUM})`, DRAWS), { answer: "#N/A", draws: 10, calls: 3 });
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

/** The noted readings of `text`, each value read without a draw. */
const undrawn = (text: string, values: readonly FormulaValue[]): Map<string, RangePlaceRead[]> =>
  new Map([[text, values.map((value) => ({ value, drew: false }))]]);

describe("readAheadTableIn", () => {
  it("answers a value read once for an argument written once", () => {
    assert.deepEqual(readAheadTableIn(undrawn("D(1)", [5]), ["2", "D(1)", "B4"])("D(1)"), [[5]]);
    assert.deepEqual(readAheadTableIn(undrawn("D(1)", [[[1, 2]]]), ["2", " D(1) "])("D(1)"), [[1, 2]]);
  });

  it("answers nothing for an argument read twice, written alike twice, or not read", () => {
    assert.equal(readAheadTableIn(undrawn("D(1)", [5, 6]), ["2", "D(1)"])("D(1)"), undefined);
    assert.equal(readAheadTableIn(undrawn("D(1)", [5]), ["D(1)", "(D(1))"])("D(1)"), undefined);
    assert.equal(readAheadTableIn(new Map(), ["2", "D(1)"])("D(1)"), undefined);
  });
});
