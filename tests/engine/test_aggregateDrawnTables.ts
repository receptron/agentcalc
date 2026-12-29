// AGGREGATE's reference form (functions 1–13) takes each argument that draws as the same arguments bound by LET do:
// calculated once, in written order, ahead of the references and of a refusal (#196), a drawn choice of a callable by
// its decider (#598). A choice whose decider is past drawnChoiceParts' grammar is read after the later draw, as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook, SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SEPARATOR = "|";
const DRAWS_SEEN = 30;
const FIRST_DRAWS = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);

/** What `formula` (no `=`) answers, and the draw a RAND() after it takes, read past an error the formula answers. */
function measured(formula: string): [unknown, number] {
  const written = String(answer(`=ISERROR(${formula})&"${SEPARATOR}"&RAND()`));
  const draw = FIRST_DRAWS.indexOf(written.slice(written.lastIndexOf(SEPARATOR) + 1));
  assert.ok(draw >= 0, `the draw after ${formula} is among the first ${DRAWS_SEEN}`);
  return [answer(`=${formula}`), draw];
}

const FUNCTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
const OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7];
const DRAWN = ["RANDARRAY(2)", "RAND()", "RANDARRAY(2)/{1,0}"];
const MORE_DRAWN = [
  "RANDARRAY(1,1)",
  "SEQUENCE(3)*RAND()",
  'IF(RANDARRAY(2)>0.5,"t",1)',
  "TAKE(RANDARRAY(3),2)",
  "EXPAND(RANDARRAY(1),3,1,)",
  "IF(RAND()>0,RANDARRAY(2),#N/A)",
  "RANDARRAY(2)*0-EXP(-720)",
  "RANDARRAY(2,1,0,1,FALSE,)",
];

/** Each call shape with a drawn argument `x`, beside the same call with its drawn arguments bound by LET. */
const shapesOf = (call: string, x: string): [string, string][] => [
  [`AGGREGATE(${call},${x},${x})`, `LET(a,${x},b,${x},AGGREGATE(${call},a,b))`],
  [`AGGREGATE(${call},A1:A4,${x})`, `LET(a,${x},AGGREGATE(${call},A1:A4,a))`],
  [`AGGREGATE(${call},${x},RANDARRAY(2))`, `LET(a,${x},b,RANDARRAY(2),AGGREGATE(${call},a,b))`],
  [`AGGREGATE(${call},A1,A1,${x},${x})`, `LET(a,${x},b,${x},AGGREGATE(${call},A1,A1,a,b))`],
];

const assertAsBound = ([formula, bound]: [string, string]): void => assert.deepEqual(measured(formula), measured(bound), formula);

/** The spill grid of a sheet holding `formula` in A1, SEQUENCE(2) in C1 and SEQUENCE(1,2,10) in B2. */
function spillsBeside(formula: string): unknown[][] {
  const [sheet] = calculateWorkbook([
    {
      name: "S",
      data: [
        [{ v: formula }, {}, { v: "=SEQUENCE(2)" }],
        [{}, { v: "=SEQUENCE(1,2,10)" }, {}],
      ],
    },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return sheet.data.slice(0, 2).map((cells) => cells.slice(0, 3));
}

/** What `formula` answers with a workbook function K answering 10, 20, … on each call, and how often K was called. */
function withWorkbookDraw(formula: string): [unknown, number] {
  const calls = { count: 0 };
  const drawing: FunctionDefinition = { name: "K", minArgs: 0, maxArgs: 1, handler: () => (calls.count += 1) * K_STEP };
  return [functionRegistry.withOverlay(new Map([["K", drawing]]), () => answer(formula)), calls.count];
}

const K_STEP = 10;
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

describe("AGGREGATE's reference form over drawn arguments", () => {
  it("answers and draws as the arguments bound by LET, for every function and options", () => {
    FUNCTIONS.forEach((fn) => OPTIONS.forEach((options) => DRAWN.forEach((x) => shapesOf(`${fn},${options}`, x).slice(0, 2).forEach(assertAsBound))));
  });

  it("answers and draws as bound by LET for blanks, errors written, one cell, choices and slices", () => {
    [2, 3, 9].forEach((fn) => [4, 6].forEach((options) => MORE_DRAWN.forEach((x) => shapesOf(`${fn},${options}`, x).forEach(assertAsBound))));
  });

  it("draws an argument ahead of a refusal; a tiny negative value, and a draw left untaken, as bound by LET", () => {
    [
      ["AGGREGATE(9,6,1,RANDARRAY(2))", "LET(a,RANDARRAY(2),AGGREGATE(9,6,1,a))"],
      ["AGGREGATE(2,6,A1,RANDARRAY(1)*0-EXP(-720))", "LET(a,RANDARRAY(1)*0-EXP(-720),AGGREGATE(2,6,A1,a))"],
      ['AGGREGATE(9,6,A1,IF(TRUE,"2",RAND()))', 'LET(a,IF(TRUE,"2",RAND()),AGGREGATE(9,6,A1,a))'],
      // A count its handler refuses (an odd IFS) is a call that may draw.
      ['AGGREGATE(9,6,A1,IFERROR(IFS(TRUE,RAND(),1),"2"))', 'LET(a,IFERROR(IFS(TRUE,RAND(),1),"2"),AGGREGATE(9,6,A1,a))'],
      // So is a text the evaluator refuses before calculating it (a spill reference after a call): it answers as LET does.
      ['AGGREGATE(9,6,A1,IFERROR(RAND()#,"2"))', 'LET(a,IFERROR(RAND()#,"2"),AGGREGATE(9,6,A1,a))'],
    ].forEach(([formula = "", bound = ""]) => assertAsBound([formula, bound]));
  });

  it("reads a drawn argument ahead of a reference beside it, so the spill it reads first keeps its cells", () => {
    ["RAND()", "NOW()"].forEach((draw) =>
      assert.deepEqual(spillsBeside(`=AGGREGATE(9,6,C1,HSTACK(B2+0*${draw}))`), spillsBeside(`=LET(a,HSTACK(B2+0*${draw}),AGGREGATE(9,6,C1,a))`), draw),
    );
  });

  it("binds a drawing LET argument as an outer LET binds it, its names read as values", () => {
    const LET_DRAWN = ["LET(x,RAND(),x)", "LET(x,RANDARRAY(2),y,x*2,x+y)", "LET(x,RAND(),SEQUENCE(3)*x)", 'LET(x,RAND(),IF(x>0.5,"t",x))', "LET(x,1,RAND()+x)"];
    [2, 3, 9].forEach((fn) => [4, 6].forEach((options) => LET_DRAWN.forEach((x) => shapesOf(`${fn},${options}`, x).forEach(assertAsBound))));
  });

  it("reads every argument as before beside a LET that draws nothing, or one binding a reference", () => {
    [
      ['AGGREGATE(9,4,LET(x,A1:A2,SUM(x)),IF(TRUE,"2",RAND()))', 14],
      ['AGGREGATE(9,4,A1:A2,LET(x,1,x),IF(TRUE,"2",RAND()))', 15],
    ].forEach(([formula = "", expected = 0]) => assert.equal(answer(`=${formula}`), expected, String(formula)));
    // With these draws A1 bound as a reference answers 22; bound as a value it would answer 12.
    const offset = withScriptedDraws(SCRIPT, () => answer("=AGGREGATE(9,4,A1,LET(x,A1,y,RAND(),OFFSET(x,RANDBETWEEN(0,2),0)))"));
    assert.deepEqual(offset, { answer: 22, draws: 4 });
  });

  it("calls a workbook function in an argument once, as bound by LET", () => {
    [
      ["=AGGREGATE(9,4,A1:A4,K())", "=LET(k,K(),AGGREGATE(9,4,A1:A4,k))"],
      ["=AGGREGATE(9,6,A1:A4,K())", "=LET(k,K(),AGGREGATE(9,6,A1:A4,k))"],
      ["=AGGREGATE(9,6,A1:A4,A1:A4,K())", "=LET(k,K(),AGGREGATE(9,6,A1:A4,A1:A4,k))"],
      ["=AGGREGATE(9,6,A1,K(A1:A4))", "=LET(k,K(A1:A4),AGGREGATE(9,6,A1,k))"],
      ["=AGGREGATE(9,6,A1,K(A1:A4)+1)", "=LET(k,K(A1:A4)+1,AGGREGATE(9,6,A1,k))"],
      ["=AGGREGATE(9,6,A1,SUM(K(Sheet2!A1)))", "=LET(k,SUM(K(Sheet2!A1)),AGGREGATE(9,6,A1,k))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(withWorkbookDraw(formula), withWorkbookDraw(bound), formula));
    assert.deepEqual(withWorkbookDraw("=AGGREGATE(9,6,K(),K())"), [K_STEP + 2 * K_STEP, 2]);
  });
});

describe("AGGREGATE's drawn choice of a callable", () => {
  // As LET binds it (#755): its decider drawn in its turn, the LAMBDA handed on as written and never called.
  it("decides a drawn IF or CHOOSE handing a LAMBDA in written order, as LET binds it", () => {
    [
      "IF(RAND()<0.5,5,LAMBDA(2))",
      "IF(RAND()<0.5,LAMBDA(2),5)",
      'IF(RAND()<0.5,"5",LAMBDA(2))',
      "IF(RAND()<0.5,5,LAMBDA(RAND()))",
      "CHOOSE(RANDBETWEEN(1,1),5,LAMBDA(2))",
      "CHOOSE(1+RAND(),5,LAMBDA(2))",
    ].forEach((choice) =>
      [4, 6].forEach((options) =>
        [0.3, 0.8].forEach((first) =>
          assert.deepEqual(
            withScriptedDraws([first, 0.6, 0.1, 0.9], () => answer(`=AGGREGATE(9,${options},${choice},RAND())`)),
            withScriptedDraws([first, 0.6, 0.1, 0.9], () => answer(`=LET(a,${choice},b,RAND(),AGGREGATE(9,${options},a,b))`)),
            `${choice}, options ${options}, first draw ${first}`,
          ),
        ),
      ),
    );
  });

  it("answers the decided value and takes each draw once", () => {
    const formula = "=AGGREGATE(9,6,IF(RAND()<0.5,5,LAMBDA(2)),RAND())";
    assert.deepEqual(
      withScriptedDraws([0.3, 0.8, 0.6], () => answer(formula)),
      { answer: 5.8, draws: 2 },
    );
    assert.deepEqual(
      withScriptedDraws([0.8, 0.3, 0.6], () => answer(formula)),
      { answer: 0.3, draws: 2 },
    );
  });

  it("decides a choice between two draws in its turn, after the draw before it", () => {
    const formula = "=AGGREGATE(9,6,RAND(),IF(RAND()<0.5,5,LAMBDA(2)),RAND())";
    assert.deepEqual(
      withScriptedDraws([0.3, 0.8, 0.2], () => answer(formula)),
      { answer: 0.5, draws: 3 },
    );
  });
});

describe("AGGREGATE calls whose arguments are read as before", () => {
  it("reads every argument as before when one that draws may answer a reference or chooses a callable", () => {
    [
      ["AGGREGATE(9,6,A1,RANDARRAY(2)*SUM(A1:A2),RAND())", "LET(a,RANDARRAY(2)*SUM(A1:A2),b,RAND(),AGGREGATE(9,6,A1,a,b))"],
      ["AGGREGATE(9,6,A1,RANDARRAY(2)+A1:A2,RAND())", "LET(a,RANDARRAY(2)+A1:A2,b,RAND(),AGGREGATE(9,6,A1,a,b))"],
      ["AGGREGATE(9,6,A1,A1,MAP({1;2},{2;3},RANDBETWEEN),RAND())", "LET(a,MAP({1;2},{2;3},RANDBETWEEN),b,RAND(),AGGREGATE(9,6,A1,A1,a,b))"],
      ["AGGREGATE(9,6,A1,SAMPLE({1;2;3;4},2),RAND())", "LET(a,SAMPLE({1;2;3;4},2),b,RAND(),AGGREGATE(9,6,A1,a,b))"],
      ["AGGREGATE(9,6,A1,LHS(1,2),RAND())", "LET(a,LHS(1,2),b,RAND(),AGGREGATE(9,6,A1,a,b))"],
      ['AGGREGATE(9,6,A1,RANDOM.DRAW("normal",{0,1},2),RAND())', 'LET(a,RANDOM.DRAW("normal",{0,1},2),b,RAND(),AGGREGATE(9,6,A1,a,b))'],
    ].forEach(([formula = "", bound = ""]) => assertAsBound([formula, bound]));
  });

  // A decider past drawnChoiceParts' grammar (a bracketed comparison) reads as before: after the later draw (#598).
  it("reads a drawn choice of a callable whose decider is bracketed after the later draw, as before", () => {
    const choice = "CHOOSE(1+(RAND()>0.5),5,LAMBDA(2))";
    assertAsBound([`AGGREGATE(9,6,${choice},RAND())`, `LET(b,RAND(),a,${choice},AGGREGATE(9,6,a,b))`]);
  });

  it("refuses a drawn choice of a callable written with a count its call does not take before drawing it", () => {
    const formula = "=AGGREGATE(9,6,IF(RAND()<0.5,5,LAMBDA(2),3),RAND())";
    assert.deepEqual(
      withScriptedDraws([0.3, 0.8, 0.6], () => answer(formula)),
      { answer: "#ERROR!", draws: 1 },
    );
  });

  // A1's 1 and the caught "2" handed to SUM as written, which counts it.
  const CAUGHT_TEXT_AS_WRITTEN = 3;
  it("reads a text calling a function it does not know, or a name fragment, as before", () => {
    [
      'IFERROR(#N/A/FOO(1),"2")',
      'IFERROR(#N/A/ FOO(1),"2")',
      'IFERROR(1RAND(),"2")',
      'IFERROR(.RAND(),"2")',
      'IFERROR(RAND(1),"2")',
      'IFERROR(NOW(1),"2")',
      'IFERROR(RAND(#N/A),"2")',
      'IFERROR(ABS(1,RAND()),"2")',
      'IFERROR(RAND (),"2")',
      'IFERROR(SUM({RAND()}),"2")',
      'IFERROR(SUM({1,RAND()}),"2")',
    ].forEach((text) => [4, 6].forEach((options) => assert.equal(answer(`=AGGREGATE(9,${options},A1,${text})`), CAUGHT_TEXT_AS_WRITTEN, text)));
  });

  it("reads every argument as before beside a Database function, whose criteria cells may draw", () => {
    const sheet = (formula: string): unknown =>
      new SpreadsheetEngine().calculate({
        name: "S",
        data: [
          [{ v: "V" }, { v: "X" }, { v: formula }],
          [{ v: 10 }, { v: "=RAND()>0.5" }],
          [{ v: 20 }, { v: "" }],
        ],
      }).data[0]?.[2];
    assert.equal(sheet("=AGGREGATE(9,4,DSUM(A1:A3,1,B1:B2),A2,RAND())"), sheet("=LET(d,DSUM(A1:A3,1,B1:B2),r,RAND(),AGGREGATE(9,4,d,A2,r))"));
  });

  it("keeps the answers of arguments that draw nothing", () => {
    assert.equal(answer("=AGGREGATE(9,4,SEQUENCE(3),SEQUENCE(3))"), 12);
    assert.equal(answer("=AGGREGATE(9,6,A1:A4,SEQUENCE(1,1))"), answer("=SUM(A1:A4)+1"));
    assert.equal(answer("=AGGREGATE(2,6,SEQUENCE(3)/{1;0;1})"), 2);
  });
});

describe("AGGREGATE beside a LET the name scan cannot read whole", () => {
  it("reads every argument as before beside a LET reading a cell after a number", () => {
    [
      ["1A1+x", 23.8],
      [".A2+x", 12.91],
    ].forEach(([calculation = "", expected = 0]) =>
      assert.deepEqual(
        withScriptedDraws(SCRIPT, () => answer(`=AGGREGATE(9,4,A1:A2,LET(x,RAND(),${calculation}))`)),
        { answer: expected, draws: 2 },
        String(calculation),
      ),
    );
  });

  it("reads every argument as before beside a LET handing a drawing callback", () => {
    assert.deepEqual(
      withScriptedDraws(SCRIPT, () => answer("=AGGREGATE(9,4,A1:A2,LET(x,RAND(),MAP(x,LAMBDA(x,RAND()))))")),
      { answer: 12.1, draws: 4 },
    );
  });

  it("binds a LET the evaluator rewrote before the call as an outer LET binds it", () => {
    ["(LAMBDA(v,v))(x)", "IFERROR(x#,x)", "x%"].forEach((calculation) =>
      assertAsBound([`AGGREGATE(9,4,A1:A2,LET(x,RAND(),${calculation}))`, `LET(q,LET(x,RAND(),${calculation}),AGGREGATE(9,4,A1:A2,q))`]),
    );
  });

  it("reads every argument as before beside a LET calling a function named as one of its names, or binding a cell-shaped call", () => {
    [
      ["LET(x,SUM(1),sum,RAND(),x+sum)", 13.8],
      ["LET(x,LOG10(1),x+RAND())", 12.8],
      ["LET(x,RAND(),IFERROR(SUM (1),x))", 12.8],
      ['LET(x,RAND(),INDIRECT(IF(x<0.5,"A1","A2")))', 23],
      ["LET(sum,RAND(),SUM(1))", "#VALUE!"],
    ].forEach(([argument = "", expected = 0]) =>
      assert.deepEqual(
        withScriptedDraws(SCRIPT, () => answer(`=AGGREGATE(9,4,A1:A2,${argument})`)),
        { answer: expected, draws: 2 },
        String(argument),
      ),
    );
  });
});

describe("AGGREGATE beside a LET outside the grammar", () => {
  it("reads every argument as before beside a LET spaced from its bracket", () => {
    assert.deepEqual(
      withScriptedDraws(SCRIPT, () => answer("=AGGREGATE(9,4,A1:A2,LET (x,RAND(),x))")),
      { answer: "#NAME?", draws: 2 },
    );
  });

  it("reads every argument as before beside a LET calling a sampler", () => {
    assert.deepEqual(
      withScriptedDraws(SCRIPT, () => answer("=AGGREGATE(9,4,A1:A2,LET(x,RAND(),SAMPLE({1;2;3;4},2)))")),
      { answer: 17, draws: 2 },
    );
  });

  it("reads every argument as before beside a LET whose call or name follows an error, a range or a spill sign", () => {
    ["#N/A/LET(x,1,x)", "#N/A/ LET(x,1,x)"].forEach((hidden) =>
      assert.deepEqual(
        withScriptedDraws(SCRIPT, () => answer(`=AGGREGATE(9,4,A1:A2,LET(x,1,IFERROR(${hidden},RAND()*0)),IF(TRUE,"2",RAND()))`)),
        { answer: 14, draws: 2 },
        hidden,
      ),
    );
    ["#N/A/LAMBDA(x)", "#N/A/ LAMBDA(x)"].forEach((hidden) =>
      assert.deepEqual(
        withScriptedDraws(SCRIPT, () => answer(`=AGGREGATE(9,4,A1:A2,LET(x,RAND(),IFERROR(${hidden},x)))`)),
        { answer: 12.8, draws: 2 },
        hidden,
      ),
    );
    // A workbook function, called or handed as a callback, reads every argument as before.
    ["K()", "MAP(x,K)", "BYROW(x,K)", "K(A1:LET(x,A2,x))", "K(A1:LAMBDA(x))", "K(A1:SPARKLINE({1,2}))", "K(A1:RAND(1))", "K(A1#/LET(x,1,x))"].forEach(
      (hidden) =>
        assert.deepEqual(
          withScriptedDraws(SCRIPT, () => withWorkbookDraw(`=AGGREGATE(9,4,A1:A2,LET(x,RAND(),${hidden}))`)),
          { answer: [32, 2], draws: 2 },
          hidden,
        ),
    );
  });
});
