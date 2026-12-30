// A function lifted over an array answers element by element; a draw among its other arguments, the only call there
// read as one value, is calculated once and spread over the elements, as the same draw bound by LET is (#575).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valueBelow, valuesOn } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { liftedSpreadingDraws } from "../../src/engine/drawnOperands.ts";
import { CALL_NAMES, functionRegistry, liftedOperands } from "../../src/engine/registry.ts";
import { keepsDrawnArgument, readsAlikeAgain } from "../../src/engine/computedRangeReads.ts";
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
    readsAgain: (text: string) => readsAlikeAgain(name, args, text),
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
      ['=IFERROR(TEXTJOIN(",",,ROUND({1;2},LN(RAND()-1))),"e")&"|"&RAND()', '=LET(r,LN(RAND()-1),IFERROR(TEXTJOIN(",",,ROUND({1;2},r)),"e"))&"|"&RAND()'],
      ['=TEXTJOIN(",",,POWER(RAND()*5,RANDARRAY(2)))&"|"&RAND()', '=LET(r,RAND()*5,t,RANDARRAY(2),TEXTJOIN(",",,POWER(r,t)))&"|"&RAND()'],
      ['=TEXTJOIN(",",,TRUNC(S!A1:A3,RANDBETWEEN(0,2)))&"|"&RAND()', '=LET(r,RANDBETWEEN(0,2),TEXTJOIN(",",,TRUNC(S!A1:A3,r)))&"|"&RAND()'],
      ['=TEXTJOIN(",",,MOD(RANDARRAY(2),RANDBETWEEN(1,3)))&"|"&RAND()', '=LET(t,RANDARRAY(2),r,RANDBETWEEN(1,3),TEXTJOIN(",",,MOD(t,r)))&"|"&RAND()'],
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

  it("draws only where every element reads it, a number in each argument before it; elsewhere as on main", () => {
    const rows = [[1], [2], ["=NA()"]];
    const wrapped = (call: string) => `=IFERROR(TEXTJOIN(",",,${call}),"err")&"|"&RAND()`;
    [
      ["ROUND({#N/A;#N/A},RAND())", "err|0.2", 1],
      ["ROUND({1;2}/0,RAND())", "err|0.2", 1],
      ["ROUND(A1:A2/0,RAND())", "err|0.2", 1],
      ['ROUND({"bad";"bad"},RAND())', "err|0.2", 1],
      ["ROUND(A2:A3,RAND())", "err|0.8", 2],
      ["COMPLEX(,{1;2},RAND())", "err|0.2", 1],
      ["DATE({#N/A;#N/A},1,RAND())", "err|0.3", 3],
      ["ROUND({#N/A;1.26},RAND()*3)", "err|0.8", 2],
      ["RATIONAL({1;2},0,RAND())", "err|0.2", 1],
      ["VALUETOTEXT(RAND(),{2;2})", "err|0.2", 1],
      ["BASE(RAND(),2,{#N/A;#N/A})", "err|0.2", 1],
      ["CONCATENATE(1e999,{1;2},RAND())", "err|0.2", 1],
      ["ROUND({1e999;1e999},RAND())", "err|0.2", 1],
      ["ROUND({1;2}+0,RAND())", "1,2|0.3", 3],
      ["CONCATENATE({1;2},RAND(),{1;2;3})", "err|0.3", 3],
      ["ROUND({1;2},RAND(),1)", "err|0.2", 1],
    ].forEach(([call = "", answer, draws]) =>
      assert.deepEqual(
        withScriptedDraws([0.2, 0.8, 0.3], () => valueBelow(rows, wrapped(String(call)))),
        { answer, draws },
        String(call),
      ),
    );
  });
});

describe("a draw among the arguments of a function of two numbers", () => {
  const TWO_NUMBERS = ["QUOTIENT", "MROUND", "COMBIN", "COMBINA", "PERMUT", "ATAN2"];

  it("answers as the draw bound by LET, on either side of the table", () => {
    TWO_NUMBERS.forEach((name) =>
      [
        [`=TEXTJOIN(",",,${name}({7;9},RAND()*5+1))&"|"&RAND()`, `=LET(r,RAND()*5+1,TEXTJOIN(",",,${name}({7;9},r)))&"|"&RAND()`],
        [`=TEXTJOIN(",",,${name}(RAND()*5+9,S!A1:A3))&"|"&RAND()`, `=LET(r,RAND()*5+9,TEXTJOIN(",",,${name}(r,S!A1:A3)))&"|"&RAND()`],
        [
          `=TEXTJOIN(",",,${name}(RANDARRAY(2,1,5,50,TRUE),RANDBETWEEN(1,4)))&"|"&RAND()`,
          `=LET(t,RANDARRAY(2,1,5,50,TRUE),r,RANDBETWEEN(1,4),TEXTJOIN(",",,${name}(t,r)))&"|"&RAND()`,
        ],
      ].forEach(([lifted = "", bound = ""]) => assert.equal(answer(lifted), answer(bound), lifted)),
    );
  });

  it("draws per element, as on main, where an element before the draw holds no number", () => {
    const wrapped = (name: string) => `=IFERROR(TEXTJOIN(",",,${name}({#N/A;"x"},RAND())),"err")&"|"&RAND()`;
    TWO_NUMBERS.forEach((name) =>
      assert.deepEqual(
        withScriptedDraws([0.2, 0.8, 0.3], () => valueBelow([[1]], wrapped(name))),
        { answer: "err|0.3", draws: 3 },
        name,
      ),
    );
  });
});

describe("where a lifted function spreads a draw, and where not", () => {
  it("does not look through a table of many elements, so it draws per element there", () => {
    [
      '=ROWS(ROUND(SEQUENCE(4096),RAND()))&"|"&RAND()',
      '=SUM(POWER(SEQUENCE(4096,1,2,0),RAND()))&"|"&RAND()',
      '=SUM(ROUND(B1:B4096,RAND()))&"|"&RAND()',
    ].forEach((formula) => assert.equal(withScriptedDraws([0.2], () => valueBelow([[1]], formula)).draws, 4097, formula));
  });

  it("leaves a call unchanged where a table beside the draw reads Database criteria again", () => {
    const rows = [
      ["k", "x"],
      [1, "=RAND()>0.5"],
      [2, ""],
    ];
    const formula = "=POWER(RAND(),SEQUENCE(1+DCOUNT(A1:A3,1,B1:B2)))";
    assert.deepEqual(
      withScriptedDraws([0.8, 0.8, 0.2, 0.2, 0.8, 0.8, 0.3, 0.4], () => valueBelow(rows, formula)),
      { answer: 0.2, draws: 5 },
    );
  });

  it("reads a trailing empty place as the call does", () => {
    const drawn = (formula: string) => withScriptedDraws([0.2, 0.8, 0.3], () => valueBelow([[1]], formula));
    assert.deepEqual(drawn('=TEXTJOIN(",",,POWER({1;2},RAND(),))&"|"&RAND()'), drawn('=TEXTJOIN(",",,POWER({1;2},RAND()))&"|"&RAND()'));
  });
  it("is marked only for a function answering element by element, beside a table it is lifted over, with no other call", () => {
    assert.deepEqual(spreadOperands("ROUND({1;2},RAND()*5)"), [{ text: "{1;2}" }, { text: "RAND()*5", spreadDraw: true }]);
    assert.deepEqual(spreadOperands("IF({TRUE;TRUE},RAND())"), [{ text: "{TRUE;TRUE}" }]);
    assert.deepEqual(spreadOperands("ROUND({1;2},RAND()*ABS(5))"), [{ text: "{1;2}" }]);
    assert.deepEqual(spreadOperands("ROUND({1;2},RAND()+RAND())"), [{ text: "{1;2}" }]);
    assert.deepEqual(spreadOperands("ROUND(1.5,RAND())"), []);
    assert.deepEqual(spreadOperands("ROUND({1;2}/0,RAND())"), [{ text: "{1;2}" }]);
    assert.deepEqual(spreadOperands("DATE(2020,{1;2},RAND())"), [{ text: "{1;2}" }]);
    assert.deepEqual(spreadOperands('POWER(RAND(),{"RAND()"})'), [{ text: '{"RAND()"}' }]);
    assert.deepEqual(spreadOperands("POWER(RAND()*5,SEQUENCE(1,1,RAND()*10)+0)"), [{ text: "SEQUENCE(1,1,RAND()*10)" }]);
    assert.deepEqual(spreadOperands("MOD({1;2},RAND())"), [{ text: "{1;2}" }, { text: "RAND()", spreadDraw: true }]);
    assert.deepEqual(spreadOperands("ROUND(RAND(),{1;2})"), [{ text: "RAND()", spreadDraw: true }, { text: "{1;2}" }]);
    assert.deepEqual(spreadOperands("QUOTIENT({7;9},RAND())"), [{ text: "{7;9}" }, { text: "RAND()", spreadDraw: true }]);
    assert.deepEqual(spreadOperands("BITAND({7;9},RAND())"), [{ text: "{7;9}" }]);
  });
});
