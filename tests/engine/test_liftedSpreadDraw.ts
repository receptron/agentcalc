// A function lifted over an array answers element by element; a draw among its other arguments, the only call there
// read as one value, is calculated once and spread over the elements, as the same draw bound by LET is (#575).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valueBelow, valuesOn } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { liftedSpreadingDraws } from "../../src/engine/drawnOperands.ts";
import { CALL_NAMES, functionRegistry, liftedOperands } from "../../src/engine/registry.ts";
import { keepsDrawnArgument } from "../../src/engine/computedRangeReads.ts";
import { parseFunctionArgs } from "../../src/engine/expressionText.ts";

const STORED = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }]] };

/** What `formula` answers alone in the first cell of the formula sheet, so its draws are seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([STORED], [formula])[0] ?? null;

/** The operands `call` is lifted over, a draw spread among them marked. */
const spreadOperands = (call: string): { text: string; spreadDraw?: boolean }[] => {
  const name = call.slice(0, call.indexOf("("));
  const args = parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1));
  const scan = {
    names: CALL_NAMES,
    isBuiltIn: (called: string) => functionRegistry.isBuiltIn(called),
    keepsWhole: (text: string) => keepsDrawnArgument(name, args, text),
  };
  return liftedSpreadingDraws(name, call, liftedOperands(name, call), scan).map(({ text, spreadDraw }) =>
    spreadDraw === true ? { text, spreadDraw } : { text },
  );
};

describe("a draw among a lifted function's arguments", () => {
  it("answers as the draw bound by LET, the next draw in the cell following it", () => {
    [
      ['=TEXTJOIN(",",,ROUND({1.11111;2.22222},RAND()*5))&"|"&RAND()', '=LET(r,RAND()*5,TEXTJOIN(",",,ROUND({1.11111;2.22222},r)))&"|"&RAND()'],
      ['=TEXTJOIN(",",,POWER({1;2;3},RAND()))&"|"&RAND()', '=LET(r,RAND(),TEXTJOIN(",",,POWER({1;2;3},r)))&"|"&RAND()'],
      ['=TEXTJOIN(",",,MOD(S!A1:A3,RANDBETWEEN(2,9)))&"|"&RAND()', '=LET(r,RANDBETWEEN(2,9),TEXTJOIN(",",,MOD(S!A1:A3,r)))&"|"&RAND()'],
      ['=TEXTJOIN(",",,ROUND(RAND(),{1;2;3}))&"|"&RAND()', '=LET(r,RAND(),TEXTJOIN(",",,ROUND(r,{1;2;3})))&"|"&RAND()'],
      ['=TEXTJOIN(",",,ROUND({1;2;3},SUM(RANDARRAY(2))))&"|"&RAND()', '=LET(r,SUM(RANDARRAY(2)),TEXTJOIN(",",,ROUND({1;2;3},r)))&"|"&RAND()'],
      ['=TEXTJOIN(",",,MOD(RANDARRAY(2)*3,RANDBETWEEN(1,3)))&"|"&RAND()', '=LET(t,RANDARRAY(2)*3,r,RANDBETWEEN(1,3),TEXTJOIN(",",,MOD(t,r)))&"|"&RAND()'],
      ['=TEXTJOIN(",",,LEFT({1.234,2.345},RANDBETWEEN(5,1)))&"|"&RAND()', '=LET(r,RANDBETWEEN(5,1),TEXTJOIN(",",,LEFT({1.234,2.345},r)))&"|"&RAND()'],
    ].forEach(([lifted = "", bound = ""]) => assert.equal(answer(lifted), answer(bound), lifted));
  });

  it("draws once where the lift falls back to the call's own reading, or the call is refused before reading", () => {
    [
      ['=ROUND({1.234},RAND()*5)&"|"&RAND()', "1.2|0.8", 2],
      ['=ROUND(SEQUENCE(1)*1.234,RAND()*5)&"|"&RAND()', "1.2|0.8", 2],
      ['=CONCATENATE({"RAND()"},RAND())&"|"&RAND()', "RAND()0.2|0.8", 2],
      ["=IFERROR(SUM(ROUND(RAND()*10,SEQUENCE(0))),RAND())", 0.8, 2],
      ["=IFERROR(SUM(ABS({1;2},RAND())),RAND())", 0.2, 1],
    ].forEach(([formula = "", answer, draws]) =>
      assert.deepEqual(
        withScriptedDraws([0.2, 0.8, 0.3], () => valueBelow([[1]], String(formula))),
        { answer, draws },
        String(formula),
      ),
    );
  });

  it("takes no draw where every element stops at an error written before it, one where only some do", () => {
    const rows = [["=NA()"], ["=NA()"], [3]];
    [
      ["=IFERROR(SUM(ROUND({#N/A;#N/A},RAND())),RAND())", 0.2, 1],
      ["=IFERROR(SUM(ROUND(A1:A2,RAND())),RAND())", 0.2, 1],
      ["=IFERROR(SUM(ROUND({#N/A;1.26},RAND()*3)),RAND())", 0.8, 2],
      ["=IFERROR(SUM(ROUND(A1:A3,RAND()*3)),RAND())", 0.8, 2],
    ].forEach(([formula = "", answer, draws]) =>
      assert.deepEqual(
        withScriptedDraws([0.2, 0.8], () => valueBelow(rows, String(formula))),
        { answer, draws },
        String(formula),
      ),
    );
  });

  it("is marked only for a function answering element by element, beside a table it is lifted over, with no other call", () => {
    assert.deepEqual(spreadOperands("ROUND({1;2},RAND()*5)"), [{ text: "{1;2}" }, { text: "RAND()*5", spreadDraw: true }]);
    assert.deepEqual(spreadOperands("IF({TRUE;TRUE},RAND())"), [{ text: "{TRUE;TRUE}" }]);
    assert.deepEqual(spreadOperands("ROUND({1;2},RAND()*ABS(5))"), [{ text: "{1;2}" }]);
    assert.deepEqual(spreadOperands("ROUND({1;2},RAND()+RAND())"), [{ text: "{1;2}" }]);
    assert.deepEqual(spreadOperands("ROUND(1.5,RAND())"), []);
  });
});
