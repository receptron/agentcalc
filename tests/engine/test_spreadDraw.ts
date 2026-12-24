// A call that draws and answers one value, standing as an operand of an expression over arrays, is calculated once
// and spread over the elements, as the same draw bound by LET is (#546); a later draw in the cell is the next one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { operandsSpreadingDraws } from "../../src/engine/drawnOperands.ts";
import { CALL_NAMES } from "../../src/engine/registry.ts";

const STORED = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }]] };

/** What `formula` answers alone in the first cell of the formula sheet, so its draws are seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([STORED], [formula])[0] ?? null;

const SPREAD = [
  ['=TEXTJOIN(",",,{1;2;3}*RAND())&"|"&RAND()', '=LET(r,RAND(),TEXTJOIN(",",,{1;2;3}*r))&"|"&RAND()'],
  ['=SUM({1;2;3}*RAND())&"|"&RAND()', '=LET(r,RAND(),SUM({1;2;3}*r))&"|"&RAND()'],
  ['=TEXTJOIN(",",,S!A1:A3*RAND())&"|"&RAND()', '=LET(r,RAND(),TEXTJOIN(",",,S!A1:A3*r))&"|"&RAND()'],
  ['=TEXTJOIN(",",,SEQUENCE(3)+ROUND(RAND(),2))&"|"&RAND()', '=LET(r,ROUND(RAND(),2),TEXTJOIN(",",,SEQUENCE(3)+r))&"|"&RAND()'],
  ['=MATCH(2,SEQUENCE(3)*RANDBETWEEN(1,1),0)&"|"&RAND()', '=LET(r,RANDBETWEEN(1,1),MATCH(2,SEQUENCE(3)*r,0))&"|"&RAND()'],
  ['=TEXTJOIN(",",,{1;2}*NOW())', '=LET(r,NOW(),TEXTJOIN(",",,{1;2}*r))'],
];

describe("a draw spread over an expression over arrays", () => {
  it("answers as the draw bound by LET", () => {
    SPREAD.forEach(([spread = "", bound = ""]) => assert.equal(answer(spread), answer(bound), spread));
  });

  it("multiplies every element by one draw", () => {
    const ratios = answer('=LET(t,{1;2;3}*RAND(),TEXTJOIN(",",,INDEX(t,2)/INDEX(t,1),INDEX(t,3)/INDEX(t,1)))');
    assert.equal(ratios, "2,3");
  });

  it("answers a failing draw in every element", () => {
    assert.deepEqual(valuesOn([STORED], ["=ROWS({1;2}*RANDBETWEEN(5,1))", "=INDEX({1;2}*RANDBETWEEN(5,1),2)"]), [2, "#NUM!"]);
  });
});

describe("operandsSpreadingDraws", () => {
  const spread = (formula: string) => operandsSpreadingDraws(formula, CALL_NAMES).map(({ kind, text, spreadDraw }) => [kind, text, spreadDraw === true]);

  it("counts a drawing call beside an array as an operand, marked", () => {
    assert.deepEqual(spread("{1;2}*RAND()"), [
      ["constant", "{1;2}", false],
      ["call", "RAND()", true],
    ]);
    assert.deepEqual(spread("A1:A2+ROUND(RANDBETWEEN(1,9),1)"), [
      ["range", "A1:A2", false],
      ["call", "ROUND(RANDBETWEEN(1,9),1)", true],
    ]);
  });

  it("leaves a table call that draws and every other operand as the plain scan finds it", () => {
    assert.deepEqual(spread("RANDARRAY(2)*{1;2}"), [
      ["call", "RANDARRAY(2)", false],
      ["constant", "{1;2}", false],
    ]);
    assert.deepEqual(spread("SUM(A1:A2*RAND())+{1;2}"), [
      ["call", "SUM(A1:A2*RAND())", true],
      ["constant", "{1;2}", false],
    ]);
  });

  it("counts no draw that is not called", () => {
    assert.deepEqual(spread('{1;2}&"RAND()"&ABS(1)'), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("{1;2}*RANDOMNESS(1)"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread(""), []);
    assert.deepEqual(spread("RAND()"), [["call", "RAND()", true]]);
  });
});
