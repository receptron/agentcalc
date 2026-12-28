// A LET binding, and a LAMBDA body a helper (MAP, BYROW, REDUCE …) invokes, holds the drawing fallback of a FILTER or
// XLOOKUP it is written as, as the cell's own formula holds it (filterOccurrences.ts): drawn only if read, once per
// binding or invocation (#680). The contract is the same text written as the cell's formula, the generated check's
// oracle, rerun with BOUND_FALLBACK_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];
const measured = (formula: string): [CellValue, number] => {
  const { answer: value, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [value, draws];
};
const expectMeasured = (cases: readonly (readonly [string, CellValue, number])[]): void =>
  cases.forEach(([formula, value, draws]) => assert.deepEqual(measured(formula), [value, draws], formula));

/** What `formula` answers in A3 below the two rows `rows`, beside the defined name `Sales2` (S!A1:A2), and how many draws it takes. */
const belowRows = (rows: readonly (readonly (string | number)[])[], formula: string): [CellValue, number] => {
  const { answer: value, draws } = withScriptedDraws(SCRIPT, () => {
    const data = [...rows.map((row) => row.map((v) => ({ v }))), [{ v: `=${formula}` }]];
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names: [{ name: "Sales2", refersTo: "=S!$A$1:$A$2" }] }]);
    return sheet?.data[2]?.[0] ?? null;
  });
  return [value, draws];
};
const named = (formula: string): [CellValue, number] => belowRows([[4], [8]], formula);
// A1 holds the text "#N/A", which a key may be; NA() is the error, which is no held scalar.
const ERROR_TEXT_ROWS = [
  ['="#N/A"', 5],
  [8, 7],
];

describe("a bound or invoked FILTER or XLOOKUP holds its drawing fallback", () => {
  it("leaves an unread fallback undrawn", () => {
    expectMeasured([
      ["SUM(MAP({1,2},LAMBDA(v,XLOOKUP(v,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))", 2, 1],
      ["SUM(MAP({1,2},LAMBDA(v,XLOOKUP(v*1+0,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))", 2, 1],
      ["LAMBDA(x,y,x+x+y)(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)),RAND())", 2.3, 1],
      ["LET(x,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)),y,RAND(),x+x+y)", 2.3, 1],
      ['LET(x,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))&"|"&RAND(),x)', "1|0.3", 1],
    ]);
  });

  it("draws each invocation's missing fallback on its own, in its turn", () => {
    expectMeasured([
      ["SUM(MAP({1,2},LAMBDA(v,FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND()*2,0)))))", 12, 2],
      ["SUM(MAP({2,3},LAMBDA(v,XLOOKUP(v,A1:A2,A1:A2,OFFSET(A1,RAND()*2,0)))))", 12, 2],
      ["LET(y,RAND(),x,FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND()*2,0)),x+y)", 11.3, 2],
    ]);
  });

  it("binds the reference a missing lookup's fallback names", () => {
    expectMeasured([
      ["LET(x,XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND(),0)),ISREF(x))", true, 1],
      ["LET(x,XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*4,0)),ROW(x))", 2, 1],
      // A key bound by LET or handed by a helper picks no reference, as on main: the lookup answers the fallback's value.
      ["LET(k,99,x,XLOOKUP(k,A1:A2,A1:A2,OFFSET(A1,RAND(),0)),ISREF(x))", false, 1],
    ]);
  });

  it("takes a key bound to text spelled as an error code as text", () => {
    [
      ['LET(k,"#N/A",x,XLOOKUP(k,A1:A2,B1:B2,OFFSET(A1,RAND(),0)),x+RAND())', 5.3, 1],
      ['MAP("#N/A",LAMBDA(k,XLOOKUP(k,A1:A2,B1:B2,OFFSET(A1,RAND(),0))))', 5, 0],
    ].forEach(([formula, value, draws]) => assert.deepEqual(belowRows(ERROR_TEXT_ROWS, String(formula)), [value, draws], String(formula)));
  });

  it("resolves a held fallback with the sheet's extent and names, as the cell does", () => {
    const wholeRow = 'INDIRECT("1:"&RANDBETWEEN(2,2))';
    expectMeasured([
      [`SUM(XLOOKUP(99,A1:A2,A1:A2,${wholeRow}))`, 102, 1],
      [`LET(x,SUM(XLOOKUP(99,A1:A2,A1:A2,${wholeRow})),x)`, 102, 1],
      [`INDEX(MAP({99},LAMBDA(v,SUM(XLOOKUP(99,A1:A2,A1:A2,${wholeRow})))),1,1)`, 102, 1],
      [`LET(x,FILTER(A1:A2,A1:A2>99,${wholeRow}),SUM(x))`, 102, 1],
      [`LET(x,SUM(XLOOKUP(1,A1:A2,A1:A2,${wholeRow})),x)`, 1, 0],
    ]);
    ["SUM(XLOOKUP(99,A1:A2,A1:A2,@))", "LET(x,SUM(XLOOKUP(99,A1:A2,A1:A2,@)),x)", "INDEX(MAP({99},LAMBDA(v,SUM(XLOOKUP(99,A1:A2,A1:A2,@)))),1,1)"].forEach(
      (form) => {
        const formula = form.replace("@", 'INDIRECT("Sales"&RANDBETWEEN(2,2))');
        assert.deepEqual(named(formula), [12, 1], formula);
      },
    );
  });

  it("reads as before where nothing is held", () => {
    expectMeasured([
      // A function name a LET rebinds is written out before the binding is read.
      ["LET(OFFSET,LAMBDA(a,b,c,A2),x,FILTER(A1:A2,A1:A2>5,OFFSET(A1,RAND(),0)),x)", 11, 0],
      ["MAP(NA(),LAMBDA(k,XLOOKUP(k,A1:A2,A1:A2,OFFSET(A1,RAND(),0))))", "#N/A", 1],
      // A key bound to a table, one cell or more, is not a held scalar.
      ["SUM(BYROW({1;2},LAMBDA(r,XLOOKUP(r,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))", 2, 2],
      ["SUM(BYROW({1,2},LAMBDA(r,XLOOKUP(r,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))", "#CALC!", 1],
      ["REDUCE(0,{1,2},LAMBDA(a,v,a+XLOOKUP(v,A1:A2,A1:A2,OFFSET(A1,RAND(),0))))", 2, 2],
    ]);
  });
});

const FALLBACKS = [
  "OFFSET(A1,RAND(),0)",
  "OFFSET(A1,RAND()*2,0)",
  "OFFSET(A11,RAND(),0)",
  "OFFSET(A1,RAND()*2,0):A3",
  "SUM(OFFSET(A1,RAND()*2,0))",
  "OFFSET(A1,IF(TRUE,RAND()*2),0)",
  'INDIRECT("A"&RANDBETWEEN(1,2))',
];
const KEYS = ["1", "11", "99"];
const CALLS = [
  (fallback: string, key: string): string => `FILTER(A1:A2,A1:A2>${key === "99" ? key : "0"},${fallback})`,
  (fallback: string, key: string): string => `XLOOKUP(${key},A1:A2,A1:A2,${fallback})`,
  (fallback: string, key: string): string => `XLOOKUP(${key},A1:A2,A1:A2,${fallback},0,1)`,
];
// Readers answering one value; `@` alone answers a range where the fallback is one, which a LET binds as a reference.
const READERS = ["ROWS(@)", "ABS(@+0)", '@&"|"&RAND()', "ISREF(@)", "SUM(@)", "POWER(@,@)"];
// A LAMBDA body's answer is settled to a value, so its readers answer the same for a reference and a range's cell.
const INVOKED_READERS = ["ABS(@+0)", '@&"|"&RAND()', "SUM(@)"];
const SINGLE_CELL_FALLBACKS = FALLBACKS.filter((fallback) => !fallback.includes(":"));
const GENERATED = 24;
const baseSeed = Number(process.env["BOUND_FALLBACK_SEED"] ?? Date.now() % 1_000_000);

describe(`a bound or invoked held call reads as the cell's own formula (seed ${baseSeed})`, () => {
  it("bound by LET", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED }).forEach(() => {
      const formula = pick(random, READERS).replaceAll("@", pick(random, CALLS)(pick(random, FALLBACKS), pick(random, KEYS)));
      assert.deepEqual(measured(`LET(x,${formula},x)`), measured(formula), `seed ${baseSeed}: ${formula}`);
    });
  });

  it("invoked by MAP", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED }).forEach(() => {
      const [reader, call, fallback, key] = [
        pick(random, INVOKED_READERS),
        pick(random, CALLS.slice(1)),
        pick(random, SINGLE_CELL_FALLBACKS),
        pick(random, KEYS),
      ];
      const formula = reader.replaceAll("@", call(fallback, key));
      const invoked = `INDEX(MAP({${key}},LAMBDA(v,${reader.replaceAll("@", call(fallback, "v"))})),1,1)`;
      assert.deepEqual(measured(invoked), measured(formula), `seed ${baseSeed}: ${invoked}`);
    });
  });
});
