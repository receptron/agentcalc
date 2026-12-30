// A call lifted over a drawing table call inside one of its arguments draws that call once, as the same call bound by
// LET does (#968); liftDrawHold.ts decides where the lift's draw is held.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import type { ArrayOperand } from "../../src/engine/arrayExpression.ts";
import { heldLiftDraws, type LiftRead } from "../../src/engine/liftDrawHold.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2 blank, A3 = 3: the formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [""], [3]];
const SCRIPT = [0.3, 0.8, 0.5];
const REDUCE_DRAW = "REDUCE(1,{1},LAMBDA(a,b,RANDBETWEEN(a,b)))";

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

const drawn = (formula: string): { answer: CellValue; draws: number } => {
  const { answer, draws } = withScriptedDraws(SCRIPT, () => valueBelow(ROWS, formula));
  return { answer: shown(answer), draws };
};

describe("a call lifted over a drawing call inside one of its arguments", () => {
  it("draws it once, as the issue's sheet shows and as the LET form does", () => {
    const rows: readonly (readonly [string, string])[] = [
      ["=SEQUENCE(1,1,RANDARRAY(1)+0)", "=LET(h,RANDARRAY(1),SEQUENCE(1,1,h+0))"],
      ["=ABS(SEQUENCE(1,1,RANDARRAY(1)+0))", "=LET(h,SEQUENCE(1,1,RANDARRAY(1)+0),ABS(h))"],
      ["=ROUND(RANDARRAY(1)*2+SUM(A1:A3),0)", "=LET(h,RANDARRAY(1),ROUND(h*2+SUM(A1:A3),0))"],
      ['=COUNTIF(A1:A3,">"&RANDARRAY(1)*2)', '=LET(h,RANDARRAY(1),COUNTIF(A1:A3,">"&h*2))'],
      ["=ROUND(RANDARRAY(1)+#N/A/SUM(A1:A3),0)", "=LET(h,RANDARRAY(1),ROUND(h+#N/A/SUM(A1:A3),0))"],
      ["=ABS(SUM(A1:A3)+RANDARRAY(1))", "=LET(h,RANDARRAY(1),ABS(SUM(A1:A3)+h))"],
      ['=ROUND(RANDARRAY(1)*10+0*("a"":b"="a"),0)', '=LET(h,RANDARRAY(1),ROUND(h*10+0*("a"":b"="a"),0))'],
    ];
    rows.forEach(([formula, bound]) => {
      assert.equal(drawn(formula).draws, 1, formula);
      assert.deepEqual(drawn(formula), drawn(bound), formula);
    });
  });

  it("draws and answers as the same call bound by LET across calls, operands and readers", () =>
    OUTERS.forEach((outer) =>
      DRAWS.forEach((draw) =>
        FORMS.forEach((form) =>
          WRAPS.forEach((wrap) => {
            const written = (operand: string): string => wrap.replace("@", outer.replace("@", form.replace("X", operand)));
            const lifted = drawn(`=${written(draw)}`);
            const bound = drawn(`=LET(h,${draw},${written("h")})`);
            assert.equal(lifted.draws, bound.draws, written(draw));
            if (VALUE_WRAPS.has(wrap)) assert.deepEqual(lifted.answer, bound.answer, written(draw));
          }),
        ),
      ),
    ));

  it("reads as before where a range stands beside a held call, a drawing one or not", () => {
    assert.deepEqual(drawn("=ABS((RANDARRAY(1)+0):A3)"), { answer: "#VALUE!", draws: 2 });
    assert.deepEqual(drawn("=ROUND(RANDARRAY(1)+1,(SEQUENCE(1)+0):A3)"), { answer: "#VALUE!", draws: 2 });
  });

  it("reads as before where a quote inside a literal stands before a callback or a range beside the held call", () => {
    assert.equal(drawn('=ABS(RANDARRAY(1)+LEN("a""b")+#N/A/MYADD)').draws, 2);
    assert.equal(drawn('=IFERROR(ABS(LEN("a""b")+(RANDARRAY(1)+0):A3),RANDBETWEEN(1,100))').draws, 3);
  });
});

const OUTERS = [
  "ABS(@)",
  "ROUND(@,1)",
  "SEQUENCE(1,1,@)",
  "INT(@*9)",
  "MOD(@,0.3)",
  'TEXT(@,"0.00")',
  'REPT("a",@*3)',
  "XLOOKUP(@,A1:A3,A1:A3,0)",
  "MATCH(@,A1:A3,1)",
  'COUNTIF(A1:A3,">"&@)',
  "IFERROR(@/0,SUM(A1:A3))",
];
const DRAWS = ["RANDARRAY(1)", "RANDARRAY(1,1,1,9,TRUE)", "SORT(RANDARRAY(1))", REDUCE_DRAW, "RANDARRAY(0)"];
const FORMS = ["X+0", "X*2", "-X", "( X )", 'X&""', "X>0.5", "A1+X", "X/0"];
const WRAPS = ["@", "@+0", "IFERROR(@,9)", "TYPE(@)"];
const VALUE_WRAPS = new Set(["@", "@+0", "IFERROR(@,9)"]);

const operandIn = (call: string, text: string): ArrayOperand => {
  const start = call.indexOf(text);
  return { kind: "call", start, end: start + text.length, text };
};
const readOf = (text: string): LiftRead => ({ text, place: 0, value: 0.5, drew: true, handed: false });

/** What `heldLiftDraws` holds for the call `call`, named by its text, whose lift read `RANDARRAY(1)` alone and drew. */
const heldIn = (call: string, name = call.slice(0, call.indexOf("("))): number =>
  heldLiftDraws(name, call, [operandIn(call, "RANDARRAY(1)")], [readOf("RANDARRAY(1)")]).length;

describe("heldLiftDraws over calls other than catchers", () => {
  it("holds a drawing call short of its argument in any public built-in that binds no names", () => {
    [
      "SEQUENCE(1,1,RANDARRAY(1)+0)",
      "ABS(RANDARRAY(1)+0)",
      "IF(RANDARRAY(1)>0.5,1,2)",
      "SUM(RANDARRAY(1)/0,A1)",
      "XLOOKUP(RANDARRAY(1)*3,A1:A3,A1:A3)",
    ].forEach((call) => assert.equal(heldIn(call), 1, call));
  });

  it("refuses a call that binds names, reads criteria, is no built-in, or is handed an argument count it does not take", () => {
    const refused: readonly (readonly [string, string?])[] = [
      ["LET(x,RANDARRAY(1)+0,x)"],
      ["LET(1,RANDARRAY(1)+0,2)"],
      ["LAMBDA(x,RANDARRAY(1)+x)"],
      ["LAMBDA(RANDARRAY(1)+0)"],
      ["DSUM(A1:A3,1,RANDARRAY(1)+0)"],
      ["MYF(RANDARRAY(1)+0)"],
      ["ABS(RANDARRAY(1)+0,1)"],
      ["ABS(RANDARRAY(1)+0)", "LET.VALUE"],
    ];
    refused.forEach(([call, name]) => assert.equal(heldIn(call, name), 0, call));
  });

  it("refuses a call any argument of which, outside the held calls, may hand it a callback", () => {
    [
      "ABS(RANDARRAY(1)+MYADD)",
      "ABS(RANDARRAY(1)+#N/A/MYADD)",
      "ABS(RANDARRAY(1)+#CALC!/MYADD)",
      "ABS(RANDARRAY(1)+#SPILL!/MYADD)",
      "ABS(RANDARRAY(1)+#ERROR!/MYADD)",
      "ROUND(RANDARRAY(1)+0,#CALC!/MYADD)",
      "SUM(RANDARRAY(1)+0,LET(x,1,x))",
      "MAP(RANDARRAY(1)+0,LAMBDA(x,x))",
      "REDUCE(0,RANDARRAY(1)+0,MYADD)",
      "BYROW(RANDARRAY(1)+0,LAMBDA(r,r))",
    ].forEach((call) => assert.equal(heldIn(call), 0, call));
  });
});
