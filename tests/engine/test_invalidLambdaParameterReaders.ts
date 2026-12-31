// A LAMBDA whose parameter is no valid name (#1009). A call handed over IF's or CHOOSE's choices calls the chosen one,
// answering as that call written directly, where the invalid LAMBDA's parameters are each spelled as a name and its body
// is a literal, or a calculation of value operators over literals naming no parameter beside a function's name:
// #NAME? when it is chosen, and nothing changed when it is not. Every other reader of a choice, and any other invalid LAMBDA, reads as before. A LET binding one takes no draw for the union probe; CURVEFIT and the symbolic
// functions answer #NAME?.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { isAcceptedLetBinding } from "../../src/engine/nameBinding.ts";
import { bindsDrawFirst } from "../../src/engine/letDrawsHeld.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const NAME = "#NAME?";
// As deep as AGGREGATE's reading of drawing arguments allows, once the call is written in.
const DEEP_BODY_BRACKETS = 63;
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
// Each invalid LAMBDA whose body is a constant calculation, choosable beside a function's name.
const CONSTANT_AND_TWIN: readonly (readonly [string, string])[] = [
  ["LAMBDA(rc,1+2)", "LAMBDA(zz,1+2)"],
  ['LAMBDA(rc,"a""b"&"c")', 'LAMBDA(zz,"a""b"&"c")'],
  ["LAMBDA(x,rc,1+2)", "LAMBDA(x,zz,1+2)"],
  ["LAMBDA([I1],2^-1)", "LAMBDA([zi],2^-1)"],
];
// Each invalid LAMBDA whose body names a parameter, which is no choice a call is handed to.
const PARAMETER_BODIES = ["LAMBDA(rc,rc*2)", "LAMBDA(I1,-I1)", "LAMBDA([ı1],ı1+1%)", 'LAMBDA(rc,"a""b"&rc)', "LAMBDA(x,rc,x*rc)", "LAMBDA(q,[rc],rc*2)"];
// Brackets nested around a call, as deep as readers capping bracket depth read alike and past that.
const SURROUNDING_DEPTHS = [0, 60, 61, 62, 63, 64];
const CALLABLE_CHOICES = ["LAMBDA(q,q*2)", "LAMBDA([q],q)", "LAMBDA(q,a,a*q)", "ABS"];
const OTHER_CHOICES = [...CALLABLE_CHOICES, "1", "A1"];
const FUNCTION_CHOICES = ["ABS", "SUM", "(ABS)"];
// Each choice a constant body is not called beside: a value, a reference, a LAMBDA, a function's name a LET binds.
const NO_FUNCTION_SITES = [
  "IF(TRUE,A1,LAMBDA(rc,1+2))(2)",
  "CHOOSE(1,A1,LAMBDA(rc,1+2))(2)",
  "IF(TRUE,,LAMBDA(rc,1+2))(2)",
  "IF(TRUE,LAMBDA(q,1),LAMBDA(x,rc,2^-1))(2,3)",
];

// Answers and draws recorded from origin/main: an invalid LAMBDA spelled otherwise, or with another body, among choices.
const OTHER_SPELLINGS_AS_BEFORE: readonly (readonly [string, CellValue, number])[] = [
  ["=IF(FALSE,LAMBDA(rc,rc),ABS)(-5)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,rc*2),ABS)(-5)", "#CALC!", 0],
  ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(rc,rc*2))(3))", "#CALC!", 2],
  ["=IF(FALSE,LAMBDA(x,rc,x*rc),SUM)(2,3)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,rc*2),ABS)(.5)", "#CALC!", 0],
  ['=IF(FALSE,LAMBDA(rc,rc&"x"),ABS)("a""b")', "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(I1,-I1),ABS)(-5)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA([rc],rc*2),ABS)(-5)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(q,[rc],rc*2),SUM)(2)", "#CALC!", 0],
  ["=CHOOSE(2,ABS,LAMBDA(rc,rc+1%))(7)", "#CALC!", 0],
  ["=IF(RAND()<0.5,LAMBDA(rc,rc*2),ABS)(5)", "#CALC!", 1],
  ["=IF(RAND()<0.5,ABS,LAMBDA(rc,rc*2))(5)", "#CALC!", 1],
  ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(rc,rc))(3))", "#CALC!", 2],
  ["=IF(FALSE,LAMBDA(rc,+rc),ABS)(-5)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,rc rc),ABS)(-5)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,SUM(rc)),ABS)(-5)", "#CALC!", 0],
  ["=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(rc,SUM(rc)))(3))", "#CALC!", 2],
  ["=IF(FALSE,LAMBDA(rc,rc+A1),ABS)(-5)", "#CALC!", 0],
  ["=AGGREGATE(9,6,IF(TRUE,LAMBDA(q,1),LAMBDA(rc,rc*2))((A1,B1)))", 0, 0],
  ["=AGGREGATE(9,6,RAND(),CHOOSE(1,LAMBDA(q,RAND()),LAMBDA(rc,rc*2))(A1))", 0.3, 1],
  ["=LET(y,IF(RAND()<1,LAMBDA(q,A1),LAMBDA(rc,rc*2))(RAND()),ISREF(y))", false, 2],
  ["=IF(FALSE,LAMBDA(rc,rc*2),ABS)(A1)", "#CALC!", 0],
  ["=IF(RAND()<0.5,LAMBDA(rc,rc*2),ABS)(RAND())", "#CALC!", 2],
  ["=IF(FALSE,LAMBDA(rc,rc*2),ABS)()", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,rc*2),ABS)(-(5))", "#CALC!", 0],
  ["=IF(TRUE,LAMBDA(rc,rc*2),ABS)(-(5))", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,rc*2),ABS)((5))", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,rc<>=1),ABS)(5)", "#CALC!", 0],
  ["=IF(TRUE,LAMBDA(rc,rc<>=1),ABS)(5)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,+(rc*2)),ABS)(5)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(x,rc,x*rc),SUM)(A1,2)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(x,rc,x*rc),SUM)(2,A1)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,1,rc*2),SUM)(2,3)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,1,1+2),SUM)(2,3)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,(rc)*2),ABS)(-5)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,(1+2)),ABS)(-5)", "#CALC!", 0],
  [`=AGGREGATE(9,6,RAND(),IF(TRUE,LAMBDA(q,RAND()),LAMBDA(rc,${"1+(".repeat(DEEP_BODY_BRACKETS)}rc*2${")".repeat(DEEP_BODY_BRACKETS)}))(2))`, 0.3, 1],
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
// Answers and draws recorded from origin/main: a constant body beside no function's name nothing binds.
const NO_FUNCTION_AS_BEFORE: readonly (readonly [string, CellValue, number])[] = [
  ["=IF(TRUE,A1,LAMBDA(rc,1+2))(2)", "#REF!", 0],
  ["=CHOOSE(1,A1,LAMBDA(rc,1+2))(2)", "#REF!", 0],
  ["=IF(TRUE,,LAMBDA(rc,1+2))(2)", "#VALUE!", 0],
  ["=IF(TRUE,LAMBDA(rc,1+2),A1)(2)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,1),LAMBDA(rc,1+2))(2)", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,1+2),LAMBDA(q,q))(7)", "#CALC!", 0],
  ["=CHOOSE(2,LAMBDA(rc,1+2),LAMBDA(q,q))(7)", "#CALC!", 0],
  ["=LET(ABS,LAMBDA(q,1),IF(FALSE,LAMBDA(rc,1+2),ABS)(-5))", "#CALC!", 0],
  ["=IF(FALSE,LAMBDA(rc,1+2%),ABS)(-5)", "#CALC!", 0],
  ["=IF(TRUE,LAMBDA(q,1),LAMBDA(x,rc,1+2))(2,3)", "#CALC!", 0],
];
// Answers and draws recorded from origin/main: a choice holding a choosable invalid LAMBDA, bound, bracketed or read, with
// no call written straight after it.
const UNCALLED_AS_BEFORE: readonly (readonly [string, CellValue, number])[] = [
  ["=LET(f,IF(RAND()>0.5,LAMBDA([rc],1),1),f+f)", 2, 1],
  ["=LET(f,IF(FALSE,LAMBDA(rc,1),LAMBDA(q,q)),f(7))", "#CALC!", 0],
  ["=LET(f,IF(RAND()>0.5,LAMBDA([rc],1),ABS),f(-2)+f(-3))", "#CALC!", 1],
  ["=(IF(FALSE,LAMBDA(rc,1),ABS))(-5)", "#CALC!", 0],
  ["=LET(f,IF(RAND()>0.5,LAMBDA([rc],1),ABS),SUM(f,ERROR.TYPE(f)))", "#CALC!", 1],
  ["=LET(d,RAND(),f,IF(RAND()<0.5,1,LAMBDA(rc,1)),(A1,B1))", "#VALUE!", 2],
  ["=LET(f,IF(RAND()>0.5,LAMBDA(rc,1),1),SUM(f,ERROR.TYPE(f)))", "#N/A", 1],
  ["=AGGREGATE(9,6,RAND(),IF(RAND()<0.5,1,LAMBDA(rc,1)))", 0.8, 3],
  ["=ERROR.TYPE(AGGREGATE(9,6,RAND(),IF(RAND()<0.5,LAMBDA(rc,1),A1)))", "#N/A", 2],
  ["=ROWS(IF(RAND()>0.5,1,LAMBDA(rc,1)))", 1, 2],
  ["=LET(d,RAND(),f,IF(RAND()<0.5,1,LAMBDA([rc],1)),(A1,B1))", "#VALUE!", 2],
  ["=LET(f,IF(RAND()>0.5,LAMBDA([rc],1),1),SUM(f,ERROR.TYPE(f)))", "#N/A", 1],
  ["=AGGREGATE(9,6,RAND(),IF(RAND()<0.5,1,LAMBDA([rc],1)))", 0.8, 3],
  ["=ERROR.TYPE(AGGREGATE(9,6,RAND(),IF(RAND()<0.5,LAMBDA([rc],1),A1)))", 5, 4],
  ["=ROWS(IF(RAND()>0.5,1,LAMBDA([rc],1)))", 1, 2],
  ["=LET(d,RAND(),f,IF(RAND()<0.5,1,LAMBDA(TRUE,1)),(A1,B1))", "#VALUE!", 2],
  ["=LET(f,IF(RAND()>0.5,LAMBDA(TRUE,1),1),SUM(f,ERROR.TYPE(f)))", "#N/A", 1],
  ["=AGGREGATE(9,6,RAND(),IF(RAND()<0.5,1,LAMBDA(TRUE,1)))", 0.8, 3],
  ["=ERROR.TYPE(AGGREGATE(9,6,RAND(),IF(RAND()<0.5,LAMBDA(TRUE,1),A1)))", "#N/A", 2],
  ["=ROWS(IF(RAND()>0.5,1,LAMBDA(TRUE,1)))", 1, 2],
  ['=LET(d,RAND(),f,IF(RAND()<0.5,1,LAMBDA(rc,"t")),(A1,B1))', "#VALUE!", 2],
  ['=LET(f,IF(RAND()>0.5,LAMBDA(rc,"t"),1),SUM(f,ERROR.TYPE(f)))', "#N/A", 1],
  ['=AGGREGATE(9,6,RAND(),IF(RAND()<0.5,1,LAMBDA(rc,"t")))', 0.8, 3],
  ['=ERROR.TYPE(AGGREGATE(9,6,RAND(),IF(RAND()<0.5,LAMBDA(rc,"t"),A1)))', "#N/A", 2],
  ['=ROWS(IF(RAND()>0.5,1,LAMBDA(rc,"t")))', 1, 2],
];

const shown = (value: CellValue): CellValue => (isSpreadsheetErrorValue(value) ? value.code : value);

/** What `formula` answers on the passed-reference sheet while RAND answers SCRIPT, and how many draws it took. */
const drawn = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws(SCRIPT, () => shown(answer(formula)));

/** Formulas that call, or bind and call, a choice between `chosen` and `other`, the chosen one picked. */
const choiceCalls = (chosen: string, other: string): string[] => [
  `=IF(TRUE,${chosen},${other})(-5)`,
  `=IF(FALSE,${other},${chosen})(-5)`,
  `=CHOOSE(2,${other},${chosen})(7)`,
  `=IF(RAND()<0.5,${chosen},${other})(2)`,
  `=SUM(IF(RAND()>0.5,${other},${chosen})(2))`,
];

/** Formulas handing a call over a choice between `other` and an unchosen `invalid`, each with the call written in place. */
const distributedInPlace = (other: string, invalid: string): (readonly [string, string])[] => [
  [`=IF(TRUE,${other},${invalid})(-5)`, `=IF(TRUE,${other}(-5),${invalid}(-5))`],
  [`=CHOOSE(1,${other},${invalid})(7)`, `=CHOOSE(1,${other}(7),${invalid}(7))`],
  [`=IF(RAND()<0.5,${other},${invalid})(2)`, `=IF(RAND()<0.5,${other}(2),${invalid}(2))`],
  [`=SUM(RAND(),IF(RAND()>0.5,${invalid},${other})(3))`, `=SUM(RAND(),IF(RAND()>0.5,${invalid}(3),${other}(3)))`],
];

describe("a LAMBDA with an invalid parameter among the choices a call is handed to", () => {
  it("answers the issue's formulas as the chosen branch does", () => {
    assert.deepEqual(drawn("=IF(FALSE,LAMBDA(rc,1),ABS)(-5)"), { answer: 5, draws: 0 });
    assert.deepEqual(drawn("=CHOOSE(2,LAMBDA(rc,1),LAMBDA(q,q))(7)"), { answer: 7, draws: 0 });
    assert.deepEqual(drawn("=IF(FALSE,LAMBDA(rc,1+2),ABS)(-5)"), { answer: 5, draws: 0 });
    assert.deepEqual(drawn('=SUM(RAND(),IF(RAND()<1,ABS,LAMBDA(rc,"a"&"b"))(3))'), { answer: 3.3, draws: 2 });
  });

  it("answers #NAME? where it is the chosen one, as a direct call does", () => {
    INVALID_AND_TWIN.forEach(([invalid]) => {
      assert.equal(drawn(`=${invalid}(3)`).answer, NAME, invalid);
      assert.deepEqual(drawn(`=IF(RAND()<0.5,${invalid},ABS)(RAND())`), { answer: NAME, draws: 1 }, "the call's argument is not drawn");
      [...OTHER_CHOICES, invalid].forEach((other) => choiceCalls(invalid, other).forEach((formula) => assert.equal(drawn(formula).answer, NAME, formula)));
    });
  });

  it("changes nothing where it is not chosen: the call answers and draws as the chosen call written in place", () => {
    INVALID_AND_TWIN.forEach(([invalid]) =>
      CALLABLE_CHOICES.forEach((other) =>
        distributedInPlace(other, invalid).forEach(([formula, inPlace]) => assert.deepEqual(drawn(formula), drawn(inPlace), formula)),
      ),
    );
    INVALID_AND_TWIN.forEach(([invalid]) => {
      const nested = `=IF(FALSE,${invalid},AGGREGATE)(9,6,RAND(),IF(RAND()<0.5,A1,${invalid}))`;
      assert.deepEqual(drawn(nested), drawn(`=AGGREGATE(9,6,RAND(),IF(RAND()<0.5,A1,${invalid}))`), nested);
    });
  });

  it("changes nothing where it is not chosen: the call answers and draws as with its valid twin", () => {
    INVALID_AND_TWIN.forEach(([invalid, twin]) =>
      OTHER_CHOICES.forEach((chosen) =>
        choiceCalls(chosen, invalid).forEach((formula) => assert.deepEqual(drawn(formula), drawn(formula.replaceAll(invalid, twin)), formula)),
      ),
    );
  });

  it("answers and draws as with the unchosen choice renamed valid, whatever main makes of the call written out", () => {
    const renamedChoice: readonly (readonly [string, string])[] = [
      [
        "=IF(FALSE,LAMBDA(rc,1),LAMBDA(q,IF(TRUE,q,ABS)(-5)))(IF(ISERR(LAMBDA(rc,1)),ABS,SUM))",
        "=IF(FALSE,LAMBDA(zz,1),LAMBDA(q,IF(TRUE,q,ABS)(-5)))(IF(ISERR(LAMBDA(rc,1)),ABS,SUM))",
      ],
      [
        "=IF(FALSE,LAMBDA(rc,1),LAMBDA(q,IF(TRUE,q,ABS)(RAND())))(IF(TRUE,ABS,SUM))",
        "=IF(FALSE,LAMBDA(zz,1),LAMBDA(q,IF(TRUE,q,ABS)(RAND())))(IF(TRUE,ABS,SUM))",
      ],
      ["=IF(FALSE,LAMBDA(rc,1),LOG10)(100)", "=IF(FALSE,LAMBDA(zz,1),LOG10)(100)"],
      ["=LET(fn,IF,fn(FALSE,LAMBDA(rc,1),ABS)(RAND()))", "=LET(fn,IF,fn(FALSE,LAMBDA(zz,1),ABS)(RAND()))"],
    ];
    renamedChoice.forEach(([formula, twin]) => assert.deepEqual(drawn(formula), drawn(twin), formula));
    assert.deepEqual(drawn("=IF(FALSE,LAMBDA(rc,1),LAMBDA(q,IF(TRUE,q,ABS)(RAND())))(IF(TRUE,ABS,SUM))"), { answer: 0.3, draws: 1 });
    assert.deepEqual(drawn("=CHOOSE(1,LAMBDA(rc,1),ABS)(RAND())"), { answer: NAME, draws: 0 }, "the chosen call's argument is not drawn");
  });

  it("reads as before where a parameter is spelled otherwise than as a name, or the body is neither a literal nor a calculation of literals", () => {
    OTHER_SPELLINGS_AS_BEFORE.forEach(([formula, expected, draws]) => assert.deepEqual(drawn(formula), { answer: expected, draws }, formula));
  });

  it("reads as before where no call is written straight after the choice", () => {
    UNCALLED_AS_BEFORE.forEach(([formula, expected, draws]) => assert.deepEqual(drawn(formula), { answer: expected, draws }, formula));
  });
});

describe("a LAMBDA with an invalid parameter whose body is a constant calculation", () => {
  it("answers #NAME? where it is the chosen one beside a function's name, as a direct call does", () => {
    CONSTANT_AND_TWIN.forEach(([invalid]) => {
      assert.equal(drawn(`=${invalid}(3)`).answer, NAME, invalid);
      assert.deepEqual(drawn(`=IF(RAND()<0.5,${invalid},ABS)(RAND())`), { answer: NAME, draws: 1 }, "the call's argument is not drawn");
      FUNCTION_CHOICES.forEach((other) => choiceCalls(invalid, other).forEach((formula) => assert.equal(drawn(formula).answer, NAME, formula)));
    });
  });

  it("changes nothing where it is not chosen beside a function's name: as the chosen call written in place, and as with its valid twin", () => {
    CONSTANT_AND_TWIN.forEach(([invalid, twin]) =>
      FUNCTION_CHOICES.forEach((other) => {
        distributedInPlace(other, invalid).forEach(([formula, inPlace]) => assert.deepEqual(drawn(formula), drawn(inPlace), formula));
        choiceCalls(other, invalid).forEach((formula) => assert.deepEqual(drawn(formula), drawn(formula.replaceAll(invalid, twin)), formula));
      }),
    );
  });

  it("reads as before beside no function's name, or beside one a LET or LAMBDA binds", () => {
    NO_FUNCTION_AS_BEFORE.forEach(([formula, expected, draws]) => assert.deepEqual(drawn(formula), { answer: expected, draws }, formula));
  });
});

describe("an unchosen LAMBDA with an invalid parameter nested deep in brackets", () => {
  it("answers and draws as with its valid twin at every depth beside a function's name", () => {
    const nestedCall = (depth: number, unchosen: string): string =>
      `=AGGREGATE(9,6,RAND(),RAND()+${"1+(".repeat(depth)}IF(RAND()<1,ABS,${unchosen})(2)${")".repeat(depth)})`;
    [...INVALID_AND_TWIN, ...CONSTANT_AND_TWIN].forEach(([invalid, twin]) =>
      SURROUNDING_DEPTHS.forEach((depth) => assert.deepEqual(drawn(nestedCall(depth, invalid)), drawn(nestedCall(depth, twin)), `${invalid} at ${depth}`)),
    );
  });

  it("reads a constant body as before beside no function's name, at every depth", () => {
    SURROUNDING_DEPTHS.filter((depth) => depth > 0).forEach((depth) =>
      NO_FUNCTION_SITES.forEach((site) => {
        const formula = `=AGGREGATE(9,6,RAND(),RAND()+${"1+(".repeat(depth)}${site}${")".repeat(depth)})`;
        assert.deepEqual(drawn(formula), { answer: 0.8, draws: 3 }, `${site} at ${depth}`);
      }),
    );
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
    [...INVALID_AND_TWIN, ...CONSTANT_AND_TWIN]
      .map(([invalid]) => invalid)
      .concat(PARAMETER_BODIES)
      .forEach((invalid) => {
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
