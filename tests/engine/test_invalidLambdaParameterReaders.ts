// A LAMBDA whose parameter is no valid name (#1009): one whose parameters are each spelled as a name and whose body is a
// literal is a LAMBDA to the choice readers, so a call handed over IF's or CHOOSE's choices calls the chosen one, #NAME?
// as a direct call is, and an unchosen one changes nothing; any other reads there as before. A LET binding one takes no
// draw for the union probe; CURVEFIT and the symbolic functions answer #NAME?.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { isAcceptedLetBinding } from "../../src/engine/nameBinding.ts";
import { bindsDrawFirst } from "../../src/engine/letDrawsHeld.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const NAME = "#NAME?";
// The first draw below one half, the second past it.
const SCRIPT = [0.3, 0.8, 0.6];
// Each choosable invalid LAMBDA beside a valid twin that differs only in its parameter's name.
const INVALID_AND_TWIN: readonly (readonly [string, string])[] = [
  ["LAMBDA(rc,1)", "LAMBDA(zz,1)"],
  ["LAMBDA(I1,1)", "LAMBDA(zi,1)"],
  ["LAMBDA(ı1,1)", "LAMBDA(zj,1)"],
  ["LAMBDA([rc],1)", "LAMBDA([zz],1)"],
  ["LAMBDA(x,rc,TRUE)", "LAMBDA(x,zz,TRUE)"],
  ['LAMBDA(rc,"t")', 'LAMBDA(zz,"t")'],
  ['LAMBDA(rc,"a""b")', 'LAMBDA(zz,"a""b")'],
];
const OTHER_CHOICES = ["LAMBDA(q,q*2)", "LAMBDA([q],q)", "LAMBDA(q,a,a*q)", "ABS", "1", "A1"];

const shown = (value: CellValue): CellValue => (isSpreadsheetErrorValue(value) ? value.code : value);

/** What `formula` answers on the passed-reference sheet while RAND answers SCRIPT, and how many draws it took. */
const drawn = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws(SCRIPT, () => shown(answer(formula)));

/** Formulas that call, or bind and call, a choice between `chosen` and `other`, the chosen one picked. */
const choiceCalls = (chosen: string, other: string): string[] => [
  `=IF(TRUE,${chosen},${other})(-5)`,
  `=IF(FALSE,${other},${chosen})(-5)`,
  `=CHOOSE(2,${other},${chosen})(7)`,
  `=LET(f,IF(FALSE,${other},${chosen}),f(7))`,
  `=IF(RAND()<0.5,${chosen},${other})(2)`,
  `=SUM(IF(RAND()>0.5,${other},${chosen})(2))`,
];

describe("a LAMBDA with an invalid parameter among the choices a call is handed to", () => {
  it("answers the issue's formulas as the chosen branch does", () => {
    assert.deepEqual(drawn("=IF(FALSE,LAMBDA(rc,1),ABS)(-5)"), { answer: 5, draws: 0 });
    assert.deepEqual(drawn("=CHOOSE(2,LAMBDA(rc,1),LAMBDA(q,q))(7)"), { answer: 7, draws: 0 });
    assert.deepEqual(drawn("=LET(f,IF(FALSE,LAMBDA(rc,1),LAMBDA(q,q)),f(7))"), { answer: 7, draws: 0 });
  });

  it("answers #NAME? where it is the chosen one, as a direct call does", () => {
    INVALID_AND_TWIN.forEach(([invalid]) => {
      assert.equal(drawn(`=${invalid}(3)`).answer, NAME, invalid);
      assert.deepEqual(drawn(`=IF(RAND()<0.5,${invalid},ABS)(RAND())`), { answer: NAME, draws: 1 }, "the call's argument is not drawn");
      [...OTHER_CHOICES, invalid].forEach((other) => choiceCalls(invalid, other).forEach((formula) => assert.equal(drawn(formula).answer, NAME, formula)));
    });
  });

  it("changes nothing where it is not chosen: the call answers and draws as with its valid twin", () => {
    INVALID_AND_TWIN.forEach(([invalid, twin]) =>
      OTHER_CHOICES.forEach((chosen) =>
        choiceCalls(chosen, invalid).forEach((formula) => assert.deepEqual(drawn(formula), drawn(formula.replaceAll(invalid, twin)), formula)),
      ),
    );
  });

  it("reads as before where a parameter is spelled otherwise than as a name or the body is no literal", () => {
    // Answers and draws recorded from origin/main.
    const asBefore: readonly (readonly [string, CellValue, number])[] = [
      ["=IF(FALSE,LAMBDA(x,rc,x*rc),ABS)(-5)", "#CALC!", 0],
      ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(x,rc,x*rc))(3))", "#CALC!", 2],
      ["=AGGREGATE(9,6,RAND(),IF(RAND()<1,1,LAMBDA(x,rc,x*rc)))", 1.8, 4],
      ["=LET(f,IF(RAND()<1,ABS,LAMBDA(x,rc,x*rc)),RAND())", 0.8, 2],
      ["=IF(FALSE,LAMBDA(rc,A1),ABS)(-5)", "#CALC!", 0],
      ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(rc,A1))(3))", "#CALC!", 2],
      ["=AGGREGATE(9,6,RAND(),IF(RAND()<1,1,LAMBDA(rc,A1)))", 1.8, 4],
      ["=LET(f,IF(RAND()<1,ABS,LAMBDA(rc,A1)),RAND())", 0.8, 2],
      ["=IF(FALSE,LAMBDA(rc,(A1,B1)),ABS)(-5)", "#CALC!", 0],
      ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(rc,(A1,B1)))(3))", "#CALC!", 2],
      ["=AGGREGATE(9,6,RAND(),IF(RAND()<1,1,LAMBDA(rc,(A1,B1))))", "#VALUE!", 2],
      ["=LET(f,IF(RAND()<1,ABS,LAMBDA(rc,(A1,B1))),RAND())", 0.6, 3],
      ["=IF(FALSE,LAMBDA(rc,Missing!A1),ABS)(-5)", "#CALC!", 0],
      ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(rc,Missing!A1))(3))", "#CALC!", 2],
      ["=AGGREGATE(9,6,RAND(),IF(RAND()<1,1,LAMBDA(rc,Missing!A1)))", 1.8, 4],
      ["=LET(f,IF(RAND()<1,ABS,LAMBDA(rc,Missing!A1)),RAND())", 0.8, 2],
      ["=IF(FALSE,LAMBDA(Missing!A1,1),ABS)(-5)", "#CALC!", 0],
      ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(Missing!A1,1))(3))", "#CALC!", 2],
      ["=AGGREGATE(9,6,RAND(),IF(RAND()<1,1,LAMBDA(Missing!A1,1)))", 1.8, 4],
      ["=LET(f,IF(RAND()<1,ABS,LAMBDA(Missing!A1,1)),RAND())", 0.8, 2],
      ["=IF(FALSE,LAMBDA((A1,B1),1),ABS)(-5)", "#CALC!", 0],
      ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA((A1,B1),1))(3))", "#CALC!", 2],
      ["=AGGREGATE(9,6,RAND(),IF(RAND()<1,1,LAMBDA((A1,B1),1)))", "#VALUE!", 2],
      ["=LET(f,IF(RAND()<1,ABS,LAMBDA((A1,B1),1)),RAND())", 0.6, 3],
    ];
    asBefore.forEach(([formula, expected, draws]) => assert.deepEqual(drawn(formula), { answer: expected, draws }, formula));
  });

  it("is bound, held or handed on uncalled as its valid twin is, answer and draws", () => {
    const uncalled = (invalid: string, other: string): string[] => [
      `=LET(d,RAND(),f,IF(RAND()<0.5,${other},${invalid}),(A1,B1))`,
      `=LET(d,RAND(),f,IF(RAND()>0.5,${other},${invalid}),d)`,
      `=AGGREGATE(9,6,RAND(),IF(RAND()<0.5,${other},${invalid}))`,
      `=AGGREGATE(9,6,IF(RAND()<0.5,${other},${invalid}),RAND())`,
      `=IF(FALSE,${invalid},AGGREGATE)(9,6,RAND(),IF(RAND()<0.5,${other},${invalid}))`,
      `=ROWS(IF(RAND()>0.5,${other},${invalid}))`,
    ];
    INVALID_AND_TWIN.forEach(([invalid, twin]) =>
      OTHER_CHOICES.forEach((other) =>
        uncalled(invalid, other).forEach((formula) => assert.deepEqual(drawn(formula), drawn(formula.replaceAll(invalid, twin)), formula)),
      ),
    );
  });

  it("has its choice's decider drawn once where LET or AGGREGATE holds it", () => {
    assert.deepEqual(drawn("=AGGREGATE(9,6,RAND(),IF(RAND()<0.5,1,LAMBDA(rc,1)))"), { answer: 0.3, draws: 2 });
    assert.deepEqual(drawn("=LET(d,RAND(),f,IF(RAND()<0.5,LAMBDA(q,q*2),LAMBDA(rc,1)),(A1,B1))"), { answer: "#VALUE!", draws: 2 });
    assert.deepEqual(drawn("=IF(FALSE,LAMBDA(rc,1),AGGREGATE)(9,6,RAND(),IF(RAND()<0.5,1,LAMBDA(rc,1)))"), { answer: 0.3, draws: 2 });
  });
});

describe("a LET binding a LAMBDA with an invalid parameter", () => {
  it("is refused before any binding is read, so the union probe takes no draw", () => {
    assert.deepEqual(drawn("=IFERROR(SUM(LET(d,RAND(),f,LAMBDA(rc,1),(A1,B1))),RAND())"), { answer: 0.3, draws: 1 });
    assert.deepEqual(drawn("=SUM(LET(d,RAND(),f,LAMBDA(rc,1),(A1,B1)))"), { answer: NAME, draws: 0 });
    assert.deepEqual(drawn("=LET(d,RAND(),f,LAMBDA(rc,1),(A1,B1))"), { answer: NAME, draws: 0 });
  });

  it("is one LET does not accept, in every reader that asks", () => {
    assert.equal(isAcceptedLetBinding({ name: "f", written: "LAMBDA(rc,1)" }), false);
    assert.equal(isAcceptedLetBinding({ name: "rc", written: "1" }), false);
    assert.equal(isAcceptedLetBinding({ name: "f", written: "LAMBDA(x,x)" }), true);
    assert.equal(isAcceptedLetBinding({ name: "f", written: "IF(TRUE,LAMBDA(rc,1),1)" }), true, "a choice is decided where it is read");
    const isDraw = (text: string): boolean => /^\s*RAND\(\)\s*$/i.test(text);
    assert.equal(bindsDrawFirst("LET(d,RAND(),f,LAMBDA(rc,1),d)", isDraw), false);
    assert.equal(bindsDrawFirst("LET(d,RAND(),f,LAMBDA(zz,1),d)", isDraw), true);
  });
});

describe("a function reading a LAMBDA argument itself", () => {
  it("answers #NAME? for one with an invalid parameter, as a called one is", () => {
    INVALID_AND_TWIN.forEach(([invalid]) => {
      [`=DERIV.TEXT(${invalid})`, `=INTEG.TEXT(${invalid})`, `=TAYLOR(${invalid},0,2)`, `=DERIV.TEXT((${invalid}))`].forEach((formula) =>
        assert.equal(drawn(formula).answer, NAME, formula),
      );
    });
    ["LAMBDA(rc,a,a*rc)", "LAMBDA(x,rc,x*rc)", "(LAMBDA(rc,a,a*rc))", "LAMBDA(x,[I1],x)"].forEach((model) =>
      assert.equal(drawn(`=CURVEFIT({1;2;3},{2;4;6},${model})`).answer, NAME, model),
    );
  });

  it("still fits a valid LAMBDA and a model's name", () => {
    assert.equal(drawn("=CURVEFIT({1;2;3},{2;4;6},LAMBDA(x,a,a*x))").answer, "parameter");
    assert.equal(drawn('=CURVEFIT({1;2;3},{2;4;6},"power")').answer, "parameter");
    assert.equal(drawn("=DERIV.TEXT(LAMBDA(x,x^2))").answer, "2*x");
  });
});
