// A choosing call beside ':' whose chosen argument is a TAKE or DROP of a written reference at literal positions passes
// the slice's reference, as one choosing that reference written out, or an INDEX of it, does.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

// A1:A5 hold 2, 5, 7, 11, 13; the formula sits in C1, on its own in its workbook.
const VALUES = [2, 5, 7, 11, 13];

/** What `formula` answers in C1 of sheet S. */
function answerOf(formula: string): CellValue {
  const data = VALUES.map((v, row) => [{ v }, { v: null }, { v: row === 0 ? formula : null }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[0]?.[2] ?? null;
}

/** How many times `name` is called while `formula` is calculated. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    answerOf(formula);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.length;
}

// Each slice beside the reference it answers.
const SLICES: readonly (readonly [string, string])[] = [
  ["TAKE(A1:A2,1)", "A1"],
  ["TAKE(A1:A5,-2)", "A4:A5"],
  ["DROP(A1:A3,2)", "A3"],
  ["TAKE(A1:B2,1,1)", "A1"],
  ["DROP(A1:A5,1)", "A2:A5"],
  ["TAKE(A1:A2,5)", "A1:A2"],
];
// Choosing calls passing `x`.
const CHOICES = ["IF(TRUE,x)", "IF(FALSE,A5,x)", "CHOOSE(2,A5,x)", "IFS(FALSE,A5,TRUE,x)", "SWITCH(1,1,x)", "IF(RAND()<2,x)"];
const READERS = ["SUM", "COUNT", "ROWS", "ISREF"];

describe("a choosing call passing a slice beside ':'", () => {
  it("answers as the same call passing the slice's reference, at either end, under every reader", () => {
    SLICES.forEach(([slice, reference]) =>
      CHOICES.forEach((choice) =>
        ["%:A3", "A1:%"].forEach((range) =>
          READERS.forEach((reader) => {
            const formula = (passed: string): string => `=${reader}(${range.replace("%", choice.replace("x", passed))})`;
            assert.deepEqual(answerOf(formula(slice)), answerOf(formula(reference)), formula(slice));
          }),
        ),
      ),
    );
  });

  it("answers the issue's sum, and draws a drawn decision once", () => {
    assert.equal(answerOf("=SUM(IF(TRUE,TAKE(A1:A2,1)):A3)"), 14);
    assert.equal(answerOf("=SUM(A1:IF(TRUE,DROP(A1:A3,2)))"), 14);
    assert.equal(callsOf("RAND", "=SUM(IF(RAND()<2,TAKE(A1:A2,1)):A3)"), 1);
    assert.equal(callsOf("RANDBETWEEN", "=SUM(CHOOSE(RANDBETWEEN(1,1),TAKE(A1:A2,1),DROP(A1:A2,1)):A3)"), 1);
  });

  it("reads a slice at a calculated position, of a bracketed or missing reference, or of an array as before", () => {
    const formulas = ["=SUM(IF(TRUE,TAKE(A1:A2,1+0)):A3)", "=SUM(IF(TRUE,TAKE((A1:A2),1)):A3)", "=SUM(IF(TRUE,TAKE({1;2},1)):A3)"];
    assert.deepEqual(formulas.map(answerOf), ["#VALUE!", "#VALUE!", "#VALUE!"]);
    assert.equal(answerOf("=SUM(IF(TRUE,TAKE(Missing!A1:A2,1)):A3)"), "#REF!");
  });
});
