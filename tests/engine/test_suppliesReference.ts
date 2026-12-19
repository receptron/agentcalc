// Beside `:`, an IFERROR or IFNA none of whose arguments can supply a reference passes nothing, decided from its
// text before anything in it is evaluated, so a nest of them costs what it does on main (#277).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { suppliesReference } from "../../src/engine/suppliesReference.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { A1_B2, GRID, ROWS, answer, engineValues, expectAnswers } from "./passedReferenceSheet.ts";

const takesLet = (): boolean => true;

describe("suppliesReference", () => {
  it("accepts a reference, a call that may name one, and IFERROR, IFNA or LET that can pass one", () => {
    ["B2", "Sheet2!A1:B2", "(C3)", "IF(TRUE,B2,1)", "CHOOSE(1,B2)", "INDEX(A1:C3,2,2)", "OFFSET(B2,0,0)", 'INDIRECT("B2")'].forEach((text) =>
      assert.equal(suppliesReference(text, takesLet), true, text),
    );
    ["IFERROR(1/0,C3)", "IFNA(B2,0)", "IFERROR(SUM(B2),IFNA(NA(),C3))", "LET(x,B2,x)"].forEach((text) =>
      assert.equal(suppliesReference(text, takesLet), true, text),
    );
  });

  it("declines a value, a call answering a value, and IFERROR, IFNA or LET that cannot pass one", () => {
    ["1", "1/0", '"B2"', "SUM(A1:B2)", "XLOOKUP(1,A1:A3,B1:B3)", "B2+1", ""].forEach((text) => assert.equal(suppliesReference(text, takesLet), false, text));
    ["IFERROR(SUM(A1:IFERROR(B2,0)),0)", "IFNA(1/0,SUM(C3))", "IFERROR(B2)", "IFERROR(B2,C3,D4)", "LET(x,1,x+1)"].forEach((text) =>
      assert.equal(suppliesReference(text, takesLet), false, text),
    );
  });

  it("names the calls the range operator follows, by their answer beside it", () => {
    const followed = [
      "IF(TRUE,C3,0)",
      "IFS(TRUE,C3)",
      "CHOOSE(1,C3)",
      "SWITCH(1,1,C3)",
      "INDEX(A1:F10,3,3)",
      "OFFSET(C3,0,0)",
      'INDIRECT("C3")',
      "TRIMRANGE(C3)",
    ];
    followed.forEach((call) => assert.equal(answer(`=ROWS(A1:${call})`), 3, call));
    followed.forEach((call) => assert.equal(suppliesReference(call, takesLet), true, call));
    ["SUM(C3)", "XLOOKUP(23,A1:A10,C1:C10)"].forEach((call) => assert.notEqual(answer(`=ROWS(A1:${call})`), 3, call));
  });
});

const counted = { calls: 0 };
// TEST.COUNTED(x): x, each evaluation of it counted.
functionRegistry.register({
  name: "TEST.COUNTED",
  minArgs: 1,
  maxArgs: 1,
  handler: ([arg = ""], context) => {
    counted.calls += 1;
    return context.evaluateFormula(arg);
  },
});

// A nest: its core, how each level wraps the one inside, and what the nest answers at every depth.
const NESTS: readonly (readonly [string, string, (inner: string) => string, CellValue])[] = [
  ["a value nest round IFERROR", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFERROR(${inner},0))`, "#VALUE!"],
  ["a value nest round IFNA", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFNA(${inner},0))`, "#VALUE!"],
  ["a reference decoy", "B2", (inner) => `SUM(A1:IFERROR(IF(TEST.COUNTED(1)>0,B2,${inner}),0))`, A1_B2],
  ["a chooser passing the value nest", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFERROR(IF(FALSE,B2,${inner}),0))`, "#VALUE!"],
  ["a nest in a chooser's condition", "TEST.COUNTED(1)", (inner) => `SUM(A1:IFERROR(IF(${inner}>0,B2,C3),0))`, A1_B2],
];
const NEST_DEPTHS = [1, 2, 4, 8, 16];
// The core read by the formula's own evaluation, by the rewrite and by the evaluation loop's retries.
const MOST_CORE_READS = 4;
// Deep enough to show the growth, shallow enough for the IF spelling, which multiplies at every level.
const SPELLED_DEPTHS = [2, 4, 6];

/** How often the core of `formula` is evaluated in one calculation of it, and what it answers. */
function countedAnswer(formula: string): { calls: number; answer: CellValue } {
  counted.calls = 0;
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...GRID.map((row) => [...row]), [{ v: formula }]] }]);
  assert.ok(sheet, "the sheet is calculated");
  return { calls: counted.calls, answer: cellAt(sheet.data, ROWS, 0) };
}

describe("a nest of IFERRORs or IFNAs beside the range operator, calculated by the engine", () => {
  NESTS.forEach(([title, core, wrap, expected]) => {
    it(`evaluates its core a bounded number of times at every depth: ${title}`, () =>
      NEST_DEPTHS.forEach((depth) => {
        const formula = `=${Array.from({ length: depth }).reduce<string>((inner) => wrap(inner), core)}`;
        const { calls, answer: answered } = countedAnswer(formula);
        assert.deepEqual(answered, expected, formula);
        assert.ok(calls <= MOST_CORE_READS, `${calls} evaluations of the core at depth ${depth}`);
      }));
  });
});

describe("a nest whose fallback is a reference", () => {
  // Deciding the catch needs the first argument's value, which the formula's own evaluation evaluates again.
  it("evaluates its core no more often than its IF spelling does, and answers as it", () =>
    SPELLED_DEPTHS.forEach((depth) => {
      const nest = (wrap: (inner: string) => string): string => `=${Array.from({ length: depth }).reduce<string>((inner) => wrap(inner), "TEST.COUNTED(B2)")}`;
      const written = countedAnswer(nest((inner) => `SUM(A1:IFERROR(${inner},B2))`));
      const spelled = countedAnswer(nest((inner) => `SUM(A1:IF(ISERROR(${inner}),B2,${inner}))`));
      assert.deepEqual(written.answer, spelled.answer, `depth ${depth}`);
      assert.ok(written.calls <= spelled.calls, `${written.calls} evaluations against ${spelled.calls} at depth ${depth}`);
    }));
});

describe("a reference an IFERROR or IFNA passes", () => {
  it("is passed with an error in its cells, as its IF spelling passes it", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(SUM(A1:IFERROR(B2,0)),B2))", "#VALUE!"],
      ["=SUM(A1:IFERROR(SUM(B2)/0,B2))", A1_B2],
    ]);
    assert.deepEqual(
      engineValues(["ROWS(A1:IFERROR(SUM(A1:IFNA(E8,F12)),F8))", "ROWS(A1:IFNA(F8,D5))", "ROWS(A1:IFERROR(1/0,IF(TRUE,F8,0)))"]),
      new Map<string, FormulaValue>([
        ["ROWS(A1:IFERROR(SUM(A1:IFNA(E8,F12)),F8))", 8],
        ["ROWS(A1:IFNA(F8,D5))", 8],
        ["ROWS(A1:IFERROR(1/0,IF(TRUE,F8,0)))", 8],
      ]),
    );
  });

  it("is not read through a malformed chooser, which answers its error", () => {
    expectAnswers([["=SUM(A1:IFNA(IF(TRUE,B2,1,2),D5))", "#ERROR!"]]);
  });

  it("follows the one-cell range only as a direct argument", () => {
    assert.deepEqual(
      engineValues(["ROWS(A1:IFERROR(IFNA(F8:F8,D5),D5))", "ROWS(A1:IFERROR(IFNA(F8,D5),D5))"]),
      new Map<string, FormulaValue>([
        ["ROWS(A1:IFERROR(IFNA(F8:F8,D5),D5))", VALUE_ERROR],
        ["ROWS(A1:IFERROR(IFNA(F8,D5),D5))", 5],
      ]),
    );
  });
});
