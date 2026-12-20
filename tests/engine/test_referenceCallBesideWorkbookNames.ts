// A range ending in a reference call beside a choosing call (#346), in a workbook with its own functions, defined names
// or a sheet named as a function: each answer is main's for the formula as written.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { CellValue, DefinedNameSpec } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { GRID, ROWS } from "./passedReferenceSheet.ts";

// A1 + A2 + A3, OFFSET taking the second call's count as its row offset; and A1 + A2.
const [TICKED_IN_ORDER, A1_TO_A2] = [24, 12];
// main's answer and next draw, a named LAMBDA drawing for both REDUCE calls in written order.
const NAMED_DRAWS = "118|0.484973463928327";

/** What `formula` answers on sheet S beside a sheet named RAND, both holding the passed-reference grid. */
function answerIn(formula: string, names?: DefinedNameSpec[]): CellValue {
  const grid = (): { v: string | number }[][] => GRID.map((row) => [...row]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data: [...grid(), [{ v: formula }]], names },
    { name: "RAND", data: grid() },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return cellAt(sheet.data, ROWS, 0);
}

/** A workbook function answering 1, 2, … on each call, counted from its own `calls`. */
function ticking(): FunctionDefinition {
  const counter = { calls: 0 };
  return { name: "TICK", minArgs: 1, maxArgs: 2, handler: () => (counter.calls += 1) };
}

describe("a reference call beside a choosing call, in a workbook's own names", () => {
  it("keeps a workbook function handed to a helper by name in written order", () => {
    ["=SUM(REDUCE(1,{1},TICK),OFFSET(A1,REDUCE(1,{1},TICK),IF(TRUE,0)))", "=SUM(MAP({1},TICK),OFFSET(A1,MAP({1},TICK),IF(TRUE,0)))"].forEach((formula) =>
      assert.equal(
        functionRegistry.withOverlay(new Map([["TICK", ticking()]]), () => answerIn(formula)),
        TICKED_IN_ORDER,
        formula,
      ),
    );
  });

  it("keeps a defined LAMBDA handed to a helper by name in written order", () => {
    const names = [{ name: "MYDRAW", refersTo: "=LAMBDA(a,b,RANDBETWEEN(a,b))" }];
    assert.equal(answerIn('=SUM(REDUCE(1,{100},MYDRAW),OFFSET(A1,REDUCE(1,{9},MYDRAW),IF(TRUE,0)))&"|"&RAND()', names), NAMED_DRAWS);
  });

  it("resolves beside a defined constant, and on a sheet named as a function", () => {
    assert.equal(answerIn("=SUM(A1:OFFSET(A1,IF(TRUE,1),0))", [{ name: "Tax", refersTo: "=1" }]), A1_TO_A2);
    assert.equal(answerIn("=SUM(RAND!A1:OFFSET(RAND!A1,IF(TRUE,1),0))"), A1_TO_A2);
    assert.equal(answerIn("=SUM('RAND'!A1:OFFSET('RAND'!A1,IF(TRUE,1),0))"), A1_TO_A2);
  });
});
