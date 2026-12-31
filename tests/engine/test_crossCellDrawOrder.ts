// A drawing cell a formula reads is calculated once, but where its draws fall among the formula's own is outside the
// written-form equivalence (#996): each form answers an outcome of one order or the other.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A3 draws; the formula is written in C1, so A3 is not yet calculated when the formula starts.
const ROWS: StoredCellValue[][] = [[1], [2], ["=IF(RAND()<0.5,7,8)"]];
// Two draws that send A3 different ways, so the two orders answer differently.
const SCRIPT = [0.2, 0.8];
// The formula's own RAND and A3's: A3 draws once whichever order, so the count is fixed here.
const DRAWS = 2;

const drawn = (formula: string): { answer: CellValue[][]; draws: number } => withScriptedDraws(SCRIPT, () => spilledBeside(formula, ROWS));

/** `formula` draws as often as its written form `written`, twice, and answers as it does in either order: `ownFirst`, the
 *  written form with its own draw bound first, or the written form once A3 is read. */
function expectEitherOrder(formula: string, written: string, ownFirst: string): void {
  const [own, cell] = [drawn(ownFirst), drawn(`=LET(c,A3+0,${written.slice(1)})`)];
  assert.notDeepEqual(own.answer, cell.answer, `${written}: the two orders should answer differently`);
  const answered = drawn(formula);
  assert.deepEqual([answered.draws, drawn(written).draws], [DRAWS, DRAWS], formula);
  assert.ok(
    [own.answer, cell.answer].some((answer) => JSON.stringify(answer) === JSON.stringify(answered.answer)),
    formula,
  );
}

describe("a drawing cell read through a range ending at a passing call", () => {
  it("answers an outcome of one order or the other, drawing as the written range does", () => {
    const ends = ["IFERROR(A3,A3)", "IFNA(A3,A3)", "LET(x,A3,x)"];
    ends.forEach((end) => {
      expectEitherOrder(`=SUM(RAND(),A1:${end})`, "=SUM(RAND(),A1:A3)", "=LET(r,RAND(),SUM(r,A1:A3))");
      expectEitherOrder(`=(A1:${end})+RAND()`, "=A1:A3+RAND()", "=LET(r,RAND(),A1:A3+r)");
    });
  });

  it("answers an outcome of one order or the other with no range at all", () => {
    expectEitherOrder("=SUM(RAND(),IFERROR(A3,A3))", "=SUM(RAND(),A3)", "=LET(r,RAND(),SUM(r,A3))");
    expectEitherOrder("=SUM(RAND(),A1:A3)", "=SUM(RAND(),A1:A3)", "=LET(r,RAND(),SUM(r,A1:A3))");
  });
});
