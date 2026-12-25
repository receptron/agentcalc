// A call that draws and answers one value, the only call an expression over arrays reads as one value, is calculated
// once and spread over the elements, as the same draw bound by LET is (#546); a later draw in the cell is the next one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { shownChart, valuesOn } from "./formulaAnswers.ts";
import { operandsSpreadingDraws } from "../../src/engine/drawnOperands.ts";
import { CALL_NAMES, functionRegistry } from "../../src/engine/registry.ts";

const STORED = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }]] };

/** What `formula` answers alone in the first cell of the formula sheet, so its draws are seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([STORED], [formula])[0] ?? null;

const CLOCK_ELEMENTS = 2000;
const NESTING_DEPTHS = [1, 2, 4, 8];

const SPREAD = [
  ['=TEXTJOIN(",",,{1;2;3}*RAND())&"|"&RAND()', '=LET(r,RAND(),TEXTJOIN(",",,{1;2;3}*r))&"|"&RAND()'],
  ['=SUM({1;2;3}*RAND())&"|"&RAND()', '=LET(r,RAND(),SUM({1;2;3}*r))&"|"&RAND()'],
  ['=TEXTJOIN(",",,S!A1:A3*RAND())&"|"&RAND()', '=LET(r,RAND(),TEXTJOIN(",",,S!A1:A3*r))&"|"&RAND()'],
  ['=TEXTJOIN(",",,SEQUENCE(3)+ROUND(RAND(),2))&"|"&RAND()', '=LET(r,ROUND(RAND(),2),TEXTJOIN(",",,SEQUENCE(3)+r))&"|"&RAND()'],
  ['=MATCH(2,SEQUENCE(3)*RANDBETWEEN(1,1),0)&"|"&RAND()', '=LET(r,RANDBETWEEN(1,1),MATCH(2,SEQUENCE(3)*r,0))&"|"&RAND()'],
  ['=TEXTJOIN(",",,{0;0}+SUM(REDUCE(1,{100},RANDBETWEEN)))&"|"&RAND()', '=LET(s,SUM(REDUCE(1,{100},RANDBETWEEN)),TEXTJOIN(",",,{0;0}+s))&"|"&RAND()'],
  ['=TEXTJOIN(",",,{0;0}+RANDBETWEEN(B1,100))&"|"&RAND()', '=LET(r,RANDBETWEEN(B1,100),TEXTJOIN(",",,{0;0}+r))&"|"&RAND()'],
  ['=TEXTJOIN(",",,{1;2}+ROUND(RAND(),B1+2))&"|"&RAND()', '=LET(r,ROUND(RAND(),B1+2),TEXTJOIN(",",,{1;2}+r))&"|"&RAND()'],
  ['=TEXTJOIN(",",,{0;0}+RAND()-RANDARRAY(1))&"|"&RAND()', '=LET(r,RAND(),t,RANDARRAY(1),TEXTJOIN(",",,{0;0}+r-t))&"|"&RAND()'],
  ['=TEXTJOIN(",",,{0;0}+SUM(RANDARRAY(2)))&"|"&RAND()', '=LET(s,SUM(RANDARRAY(2)),TEXTJOIN(",",,{0;0}+s))&"|"&RAND()'],
];

describe("a draw spread beside a table operand that draws", () => {
  it("is drawn in written order beside an operand drawing through a helper", () => {
    [
      ["=RAND()+(REDUCE(1,{100},RANDBETWEEN)>50)", "=LET(a,RAND(),b,REDUCE(1,{100},RANDBETWEEN),a+(b>50))"],
      ["=RAND()+(INDEX(RANDARRAY(1)*100,1)>50)", "=LET(a,RAND(),b,INDEX(RANDARRAY(1)*100,1),a+(b>50))"],
      ["=RAND()+(REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b)))>50)", "=LET(a,RAND(),b,REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b))),a+(b>50))"],
      ["=RAND()+RANDARRAY(1)*0", "=LET(a,RAND(),b,RANDARRAY(1),a+b*0)"],
      ["=RANDARRAY(1)-RAND()", "=LET(b,RANDARRAY(1),a,RAND(),b-a)"],
    ].forEach(([written = "", bound = ""]) => assert.equal(answer(written), answer(bound), written));
  });
});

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
    const failing = ["=ROWS({1;2}*RANDBETWEEN(1,Nope!A1))", "=INDEX({1;2}*RANDBETWEEN(1,Nope!A1),1)", "=INDEX({1;2}*RANDBETWEEN(1,Nope!A1),2)"];
    assert.deepEqual(valuesOn([STORED], failing), [2, "#REF!", "#REF!"]);
    assert.deepEqual(valuesOn([STORED], ["=INDEX({#N/A;1}+RANDBETWEEN(5,1),1)", "=INDEX({#N/A;1}+SQRT(-1-RAND()),2)"]), ["#N/A", "#NUM!"]);
  });

  it("reads the clock once for every element", () => {
    assert.equal(answer("=LET(t,SEQUENCE(CLOCK_ELEMENTS)*0+NOW(),MAX(t)-MIN(t))".replace("CLOCK_ELEMENTS", String(CLOCK_ELEMENTS))), 0);
  });

  it("leaves every call its turn beside another call: its error, its draw and its chart", () => {
    const pairs = [
      ['=IFERROR(SUM({1;2}+NA()+ABS(S!A1)),"caught")', '=IFERROR(SUM({1;2}+NA()),"caught")'],
      ["=IFERROR(SUM({1;2}+NA()+RAND()),RAND())", "=RAND()"],
      ["=IFERROR(SUM({1;2}+ABS(NOSUCH())+RAND()),RAND())", "=RAND()"],
      ["=IFERROR(SUM({1}+SQRT(-1-RAND())+RAND()),RAND())", "=IFERROR(SUM({1}+SQRT(-1-RAND())),RAND())"],
      ["=IFERROR(SUM({1}+SQRT(-1-RAND())+ABS(1)+RAND()),RAND())", "=IFERROR(SUM({1}+SQRT(-1-RAND())),RAND())"],
      ["=IFERROR(SUM({1}+RANDBETWEEN(5,1)+RAND()),RAND())", "=IFERROR(SUM({1}+RANDBETWEEN(5,1)),RAND())"],
      ["=IFERROR(SUM({1}+SQRT(-1-RAND())+RANDARRAY(1)),RAND())", "=IFERROR(SUM(RANDARRAY(1)+{1}+SQRT(-1-RAND())),RAND())"],
    ];
    pairs.forEach(([formula = "", same = ""]) => assert.deepEqual(answer(formula), answer(same), formula));
    assert.deepEqual(shownChart('=SPARKLINE({1,2})&SPARKLINE({3,4}+0*RAND())&{"";""}'), [3, 4]);
  });

  it("calculates a call that draws nothing as often as before, however deep it nests", () => {
    const abs = functionRegistry.get("ABS");
    assert.ok(abs);
    const calls = { count: 0 };
    functionRegistry.register({ ...abs, handler: (args, context) => ((calls.count += 1), abs.handler(args, context)) });
    const nested = (depth: number): string => (depth === 0 ? "ABS(1)" : `SUM({1}+${nested(depth - 1)})`);
    try {
      const counts = NESTING_DEPTHS.map((depth) => ((calls.count = 0), answer(`=${nested(depth)}`), calls.count));
      assert.deepEqual(
        counts,
        NESTING_DEPTHS.map(() => 1),
      );
    } finally {
      functionRegistry.register(abs);
    }
  });

  it("keeps a chosen blank cell blank, drawing nothing for the branch not taken", () => {
    const sheet = { name: "S", data: [[{ v: null }]] };
    const blank = ['=TEXTJOIN(",",,{1;2}&IF(TRUE,S!A1,RAND()))&"|"&RAND()', '=TEXTJOIN(",",,IF(TRUE,S!A1,RAND())&{1;2})&"|"&RAND()'];
    const written = ['=TEXTJOIN(",",,{1;2}&"")&"|"&RAND()', '=TEXTJOIN(",",,""&{1;2})&"|"&RAND()'];
    assert.deepEqual(valuesOn([sheet], blank), valuesOn([sheet], written));
  });
});

describe("a spread draw read as the elements read it", () => {
  it("reads a drawing call answering a table as one value, as each element did", () => {
    const detail = "T.TEST({1;2;3},{3;4;5},2,2,RAND()>=0)";
    assert.deepEqual(valuesOn([STORED], [`=ROWS({1;2}+${detail})`, `=COLUMNS({1;2}+${detail})`, `=INDEX({1;2}+${detail},1)`]), [2, 1, "#VALUE!"]);
  });

  it("refuses a table past the sheet's edge before reading its elements, a failing draw included", () => {
    const below = valuesOn([STORED], ["=1", "=S!A1:A1048576+RANDBETWEEN(5,1)", "=S!A1:A1048576+RAND()"]);
    assert.deepEqual(below.slice(1), ["#SPILL!", "#SPILL!"]);
  });
});

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
const spread = (formula: string) =>
  operandsSpreadingDraws(formula, CALL_NAMES, isBuiltIn).map(({ kind, text, spreadDraw }) => [kind, text, spreadDraw === true]);
const marks = (formula: string) => spread(formula).map(([kind, , marked]) => [kind, marked]);

describe("operandsSpreadingDraws", () => {
  it("counts a built-in call drawing one value beside an array as an operand, marked", () => {
    assert.deepEqual(spread("{1;2}*RAND()"), [
      ["constant", "{1;2}", false],
      ["call", "RAND()", true],
    ]);
    assert.deepEqual(spread("A1:A2+ROUND(RANDBETWEEN(1,9),B1)"), [
      ["range", "A1:A2", false],
      ["call", "ROUND(RANDBETWEEN(1,9),B1)", true],
    ]);
    assert.deepEqual(spread("{0;0}+TODAY()"), [
      ["constant", "{0;0}", false],
      ["call", "TODAY()", true],
    ]);
    assert.deepEqual(spread("{1;2}*NOW()"), [
      ["constant", "{1;2}", false],
      ["call", "NOW()", true],
    ]);
    assert.deepEqual(spread("RANDARRAY(2)+SUM(REDUCE(1,{9},RANDBETWEEN))"), [
      ["call", "RANDARRAY(2)", false],
      ["call", "SUM(REDUCE(1,{9},RANDBETWEEN))", true],
    ]);
    assert.deepEqual(spread("SUM(A1:A2*RAND())+{1;2}"), [
      ["call", "SUM(A1:A2*RAND())", true],
      ["constant", "{1;2}", false],
    ]);
  });

  it("leaves a table call, a call that may answer a reference and a workbook function as before", () => {
    assert.deepEqual(spread("RANDARRAY(2)*{1;2}"), [
      ["call", "RANDARRAY(2)", false],
      ["constant", "{1;2}", false],
    ]);
    assert.deepEqual(spread("{1;2}&IF(TRUE,B1,RAND())&INDEX(B1:B2,RAND())&MYDRAW()"), [
      ["constant", "{1;2}", false],
      ["call", "INDEX(B1:B2,RAND())", false],
    ]);
    assert.deepEqual(spread('{1;2}&"RAND()"'), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread(""), []);
  });

  it("marks a draw only when it is the only call in the formula read as one value", () => {
    assert.deepEqual(spread("{1;2}+ABS(1)+RAND()"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("RAND()+{1;2}+ABS(1)"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("{1;2}*RAND()+RAND()"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("{1;2}*NOW()+SUM(REDUCE(1,{9},RANDBETWEEN))"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("{1;2}+NOSUCH(RAND())"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("{1;2}+SUM(MAP({1},MYDRAW),RAND())"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("{1;2}+SUM(REDUCE(1,{9},MYDRAW))+RAND()"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("IF(RAND()>0.5,B1,2)&{1;2}*RAND()"), [["constant", "{1;2}", false]]);
    assert.deepEqual(spread("RAND()+IF(TRUE,B1)&{1;2}"), [["constant", "{1;2}", false]]);
  });
});

// A reference or an array constant written in a way Excel does not read: no draw is marked beside it.
const MALFORMED_SPELLINGS = [
  "SUM(IFERROR(Nope!NOW:NOW,0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(S!RAND,0))+{1;2}",
  "SUM(RAND(),IFERROR(S!ABS,0))+{1;2}",
  "SUM(RAND(),IFERROR($NOSUCH!A1,0))+{1;2}",
  "SUM(RAND(),IFERROR($LET!A1,0))+{1;2}",
  "SUM(RAND!A1)+{1;2}",
  "SUM(RAND(),IFERROR(S!NOSUCH!A1,0))+{1;2}",
  "SUM(RAND(),IFERROR(S!'NOSUCH'!A1,0))+{1;2}",
  "SUM(RAND(),IFERROR(S!B1!B1,0))+{1;2}",
  "SUM(RAND(),IFERROR(S!$B1!B1,0))+{1;2}",
  "SUM(RAND(),IFERROR(NOSUCH!,0))+{1;2}",
  "SUM(RAND(),IFERROR({RAND;1},0))+{1;2}",
  "SUM(RAND(),IFERROR({ABS;1},0))+{1;2}",
  "SUM(RAND(),IFERROR(S!LOG10(100),0))+{1;2}",
  "SUM(RAND(),IFERROR(''!B1,0))+{1;2}",
  "SUM(RAND(),IFERROR(S!R0,0))+{1;2}",
  "SUM(RAND(),IFERROR(S!C1048577,0))+{1;2}",
  "SUM(RAND(),IFERROR(1},{1,0))+{1;2}",
  "SUM(RAND(),{1;2)+{1;2}",
  "SUM(RAND(),IFERROR(ABſ(1),0))+{1;2}",
  "SUM(RAND(),IFERROR({1TRUE;1},0))+{1;2}",
  "{1;2}+S!LOG10(RAND())",
  "{1;2}+S!RAND()",
  '{1;2}+"x"RAND()',
  "SUM(IFERROR(RAND (),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(RAND(),IFERROR(NOSUCH !B1,0))+{1;2}",
  "SUM(RAND(),IFERROR(NOSUCH! B1,0))+{1;2}",
  "SUM(IFERROR(RAND  (),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(RAND\t (),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(RAND,0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR((RAND),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(RAND+1,0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(MAP(RAND,ABS),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(REDUCE(RAND,{1},SUM),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(SCAN(1,RAND,SUM),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(BYROW(RAND,SUM),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(BYCOL(RAND,SUM),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(MAKEARRAY(RAND,1,SUM),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(MAKEARRAY(1,RAND),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(SCAN(1,RAND),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(BYROW({1},1,RAND),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(MAP({1},RAND,ABS),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IFERROR(MAP({1},RAND+1),0),SAMPLE({1;2;3},1))+{1;2}",
  "SUM(IF(FALSE,(1)RAND(),0),SAMPLE({1;2;3},1))+{0;0}",
  "{1;2}+(1)RAND()",
  "{1;2}+{1}RAND()",
  "{1;2}+1%RAND()",
  "SUM(RAND(),IF(FALSE,1'S'!A1,0))+{0;0}",
];

describe("operandsSpreadingDraws over the words a draw is written in", () => {
  it("marks a draw written only in permitted words, whatever a binding or an error literal would hide", () => {
    [
      "SUM(LET(x,RAND(),x))+{1;2}",
      "SUM(LET(ABS,RAND(),ABS))+{1;2}",
      "SUM(LET(x,RAND(),RAND,1,x))+{1;2}",
      "SUM(LET(f,RAND,f()))+{1;2}",
      "SUM(IFERROR(#N/A/NOSUCH(),RAND()))+{1;2}",
      "SUM(IFERROR(#N/A/RAND(),1))+{1;2}",
      "SUM(Sales,RAND())+{1;2}",
      "SUM(RAND(),IFERROR(B1:NOSUCH(),0))+{1;2}",
      "SUM(RAND(),IFERROR(S!NOSUCH(),0))+{1;2}",
      "SUM(RAND(),B1:LET(ABS,1,ABS))+{1;2}",
      "SUM(RAND(),IFERROR($NOSUCH(),0))+{1;2}",
      "SUM(RAND(),IFERROR([NOSUCH](),0))+{1;2}",
      "SUM(RAND(),[Sales])+{1;2}",
      "SUM(RAND(),IFERROR(1NOSUCH(),0))+{1;2}",
      "SUM(RAND(),IFERROR(.NOSUCH(),0))+{1;2}",
      'SUM(RAND(),IFERROR("x"NOSUCH(),0))+{1;2}',
      "SUM(RAND(),$LET(ABS,1,ABS))+{1;2}",
      "SUM(RAND(),$LAMBDA(ABS,ABS)(1))+{1;2}",
      "SUM(RAND(),ABS(1)(2))+{1;2}",
      '{1;2}+RAND()&"a\\"+"&ABS(1)',
      'SUM(RAND(),N("a\\""),IFERROR(NOSUCH(),0))+{1;2}',
      "SUM(RAND(),IFERROR(1ABS(1),0))+{1;2}",
      'SUM(RAND(),IFERROR("x"ABS(1),0))+{1;2}',
      "SUM(RAND(),IFERROR('S'ABS(1),0))+{1;2}",
    ].forEach((formula) => assert.deepEqual(marks(formula), [["constant", false]], formula));
  });

  it("marks no draw beside a malformed reference or array constant", () => {
    MALFORMED_SPELLINGS.forEach((formula) =>
      assert.ok(
        marks(formula).every(([, spread]) => !spread),
        formula,
      ),
    );
  });

  it("marks a draw beside well-formed words", () => {
    assert.deepEqual(marks("{0;0}+RAND()(1)"), [["constant", false]]);
    assert.deepEqual(marks("{0;0}+(RAND())(1)"), [["constant", false]]);
    assert.deepEqual(marks('SUM(RAND(),LEN("a\\"abc"))+{1;2}'), [
      ["call", true],
      ["constant", false],
    ]);
    assert.deepEqual(marks("SUM(IFERROR(B1:RAND(),0))+{1;2}"), [
      ["call", true],
      ["constant", false],
    ]);
    assert.deepEqual(marks("SUM(S!A1:B$2,'My Sheet'!$A$1,RAND(),TRUE,\"t\",1.5E+3) + {1;2}"), [
      ["call", true],
      ["constant", false],
    ]);
  });
});

describe("a spread draw beside a word the scan may not skip", () => {
  it("leaves a call run into another token its turn, as before", () => {
    const caught = '=TEXTJOIN(",",,{0;0}+SUM(RAND(),IFERROR($NOSUCH(),0)))&"|"&RAND()';
    assert.equal(answer(caught), answer('=TEXTJOIN(",",,{0;0}+SUM(RAND(),IFERROR(NOSUCH(),0)))&"|"&RAND()'));
  });

  it("reads a quote escaped inside a literal as part of it", () => {
    const spread = '=TEXTJOIN(",",,{0;0}+SUM(RAND(),LEN("a""abc")))&"|"&RAND()';
    assert.equal(answer(spread), answer('=LET(s,SUM(RAND(),LEN("a""abc")),TEXTJOIN(",",,{0;0}+s))&"|"&RAND()'));
    const beside = '=TEXTJOIN(",",,{0;0}+RAND()+N("a""")+ABS(1))&"|"&RAND()';
    assert.equal(answer(beside), answer('=TEXTJOIN(",",,{0;0}+RAND()+N("a")+ABS(1))&"|"&RAND()'));
  });

  it("reads a function's name inside a reference as no draw", () => {
    const now = '=TEXTJOIN(",",,{0;0}+SUM(IFERROR(Nope!NOW:NOW,0),SAMPLE({1;2;3},1)))&"|"&RAND()';
    assert.equal(answer(now), answer('=TEXTJOIN(",",,{0;0}+SUM(IFERROR(Nope!ABS:ABS,0),SAMPLE({1;2;3},1)))&"|"&RAND()'));
  });

  it("reads a sheet named after another, or naming no cell, as no sheet", () => {
    const chained = '=TEXTJOIN(",",,{0;0}+SUM(RAND(),IFERROR(S!NOSUCH!A1,0)))&"|"&RAND()';
    assert.equal(answer(chained), answer('=TEXTJOIN(",",,{0;0}+SUM(RAND(),IFERROR(S!$NOSUCH!A1,0)))&"|"&RAND()'));
    const unmarked = answer('=TEXTJOIN(",",,{0;0}+SUM(RAND(),IFERROR(S!$NOSUCH!A1,0)))&"|"&RAND()');
    ["S!B1!B1", "NOSUCH!"].forEach((reference) =>
      assert.equal(answer(`=TEXTJOIN(",",,{0;0}+SUM(RAND(),IFERROR(${reference},0)))&"|"&RAND()`), unmarked, reference),
    );
  });

  it("leaves a draw written after a sheet's `!` its turn, each element drawing", () => {
    const third = answer("=LET(a,RAND(),b,RAND(),RAND())");
    ["S!LOG10(RAND())", "S!RAND()"].forEach((written) => assert.equal(answer(`=IFERROR(SUM({1;2}+${written}),RAND())`), Number(third), written));
  });

  it("reads a name spaced from its bracket, or a name read as a value, as no draw", () => {
    ["RAND ()", "RAND  ()", "RAND", "(RAND)"].forEach((written) => {
      const control = written.replace("RAND", "ABS");
      const read = (text: string): CellValue => answer(`=TEXTJOIN(",",,{0;0}+SUM(IFERROR(${text},0),SAMPLE({1;2;3},1)))&"|"&RAND()`);
      assert.equal(read(written), read(control), written);
    });
  });

  it("reads a function's name in an array constant as no draw", () => {
    const spelled = (name: string): CellValue => answer(`=TEXTJOIN(",",,{0;0}+SUM(IFERROR({${name};1},0),SAMPLE({1;2;3},1)))&"|"&RAND()`);
    assert.equal(spelled("RAND"), spelled("ABS"));
  });

  it("draws a failing spread draw once, however many elements it fails in", () => {
    assert.equal(answer("=IFERROR(SUM({1;2}+RANDBETWEEN(5,1)),RAND())"), answer("=IFERROR(SUM({1}+RANDBETWEEN(5,1)),RAND())"));
  });
});

describe("a function handed to a helper by name", () => {
  it("marks the draw a helper calls at its function's place", () => {
    [
      "MAP({1},RAND)",
      "MAP({1},{2},RANDBETWEEN)",
      "REDUCE(1,{100},RANDBETWEEN)",
      "SCAN(1,{100},RANDBETWEEN)",
      "BYROW({1},RAND)",
      "BYCOL({1},RAND)",
      "MAKEARRAY(1,2,RANDBETWEEN)",
    ].forEach((handed) =>
      assert.deepEqual(
        marks(`SUM(${handed})+{1;2}`),
        [
          ["call", true],
          ["constant", false],
        ],
        handed,
      ),
    );
  });
});
