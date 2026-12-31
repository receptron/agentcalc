// Where a cell's LET bindings may hold drawn decisions beside INDIRECT calls (literalIndirectPermit.ts), both ways.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { letHoldsBesideLiteralIndirects, withLiteralIndirectsWritten, type PermitReader } from "../../src/engine/literalIndirectPermit.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { MAX_BRACKET_DEPTH } from "../../src/engine/drawingFallback.ts";
import { enterCellScope, leaveCellScope, mayHoldDecisions, mayHoldLetDecisions } from "../../src/engine/heldDecisionVeto.ts";
// The engine registers the built-in functions the registry answers for.
import "../../src/engine/index.ts";

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
// Nested catchers within and beyond the evaluator's bracket depth, the LET's and RAND's brackets counted.
const OUTER_BRACKETS = 2;
const DEPTH_WITHIN = MAX_BRACKET_DEPTH - OUTER_BRACKETS;
const DEPTH_BEYOND = DEPTH_WITHIN + 1;
/** A reader by which every reading may hold decisions. */
const HOLDING: PermitReader = { mayHold: () => true, isBuiltIn };

/** Whether a formula as written (no name or table) permits, every reading of it allowed to hold decisions. */
const permits = (formula: string): boolean => letHoldsBesideLiteralIndirects({ source: formula, resolved: formula, written: formula }, HOLDING);

/** Formulas whose INDIRECT is no literal call of one cell, or with none. */
const NO_LITERAL_CALL = [
  "SUM(A1)",
  '"INDIRECT(""A1"")"',
  '1+INDIRECT("A1")+INDIRECT(B1)+0',
  '1+INDIRECT("A"&1)+0',
  '1+INDIRECT("A1",TRUE)+0',
  '1+INDIRECT ("A1")+0',
  '1+INDIRECT( "A1")+0',
  '1+INDIRECT("A1" )+0',
  '1+INDIRECT("Sheet2!A1")+0',
  "1+INDIRECT(\"'S'!A1\")+0",
  '1+INDIRECT("XFE1")+0',
  '1+INDIRECT("A0")+0',
  '1+INDIRECT("A1:B")+0',
  '1+INDIRECT("A1:A1")+0',
  '1+INDIRECT("$A$1:a1")+0',
  '1+INDIRECT("A1:A2")+0',
  '1+INDIRECT("A$")+0',
  '1+INDIRECT("A:A")+0',
  '1+INDIRECT("1:1")+0',
  '1+INDIRECT("R1C1")+0',
  '1+INDIRECT("name")+0',
  '1+INDIRECT("")+0',
  "MAP(A1,INDIRECT)",
  '1+ıNDIRECT("A1")+0',
  '1+INDIRECT("A1")+ıNDIRECT("A1")+0',
  '1+INDIRECT("A1"+0',
];

/** Literal INDIRECT calls read otherwise than as the right operand of binary arithmetic. */
const NOT_READ_BY_ARITHMETIC = [
  'INDIRECT("A1")',
  'INDIRECT("A1")+1',
  '1+INDIRECT("A1")',
  '+INDIRECT("A1")',
  '(-INDIRECT("A1"))',
  'ISREF(INDIRECT("A1"))',
  'LET(e,INDIRECT("A1"),e)',
  '1+INDIRECT("A1"):A2',
  '1+INDIRECT("A1") A2',
  '1+@INDIRECT("A1")',
  '1@INDIRECT("A1")',
  '1+ INDIRECT("A1")',
  '1 +INDIRECT("A1")+0',
  '1+INDIRECT("A1")&"x"',
  '1&INDIRECT("A1")',
  '1+INDIRECT("A1")%',
  '1+INDIRECT("A1")#',
  '1=INDIRECT("A1")',
  '1+INDIRECT("A1")^2',
  '(1=INDIRECT("A1"))',
  '(1+INDIRECT("A1")=1)',
  '{1,2}+INDIRECT("A1")+0',
  '1%+INDIRECT("A1")+0',
  '(1) +INDIRECT("A1")+0',
  '(1)+ INDIRECT("A1")+0',
];

/** Whole LETs whose draws fall outside one plain drawn choice bound to a name. */
const DRAWING_ELSEWHERE = [
  'LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+RAND()+INDIRECT("A1"))',
  'LET(e,INDIRECT("A1"),d,A1,SUM(d:A4)+RAND()+e)',
  'LET(r,RAND(),d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A1,INDIRECT("A2")),SUM(d:A4))',
  'LET(d,IF(RAND()<0.5,A1,A2),e,LAMBDA(x,x+RAND())(1),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+IFERROR(ıNDIRECT("A1"),0))',
  'LET(z,LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)),SUM(z)+INDIRECT("A1"))',
  'LET(f,LAMBDA(x,x+RAND()),d,A1,SUM(d:A4)+f(1)+INDIRECT("A1"))',
  'LET(f,IF(RAND()<0.5,ABS,SIGN),1+INDIRECT("A1"))',
  'LET(f,ABS,z,IF(RAND()<0.5,f,A1),1+INDIRECT("A1"))',
  'LET(f,LAMBDA(x,x),z,IF(RAND()<0.5,f,A1),1+INDIRECT("A1"))',
  'LET(g,A1,d,IF(RAND()<0.5,g,A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,S!A1,A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A:A,A2),SUM(d)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1")+f(1))',
  'LET(e,0+INDIRECT("A1"),RAND()+e)',
  'LET(e,0+INDIRECT("A1"),RAND()+A1)',
  'LET(f,LAMBDA(x,x),d,IF(RAND()<0.5,A2,f(A3)),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A1,0+INDIRECT("A2")),SUM(d:A4))',
  'LET(f,LAMBDA(x,x+RAND()),1+INDIRECT("A1"))',
  'LET(f,LAMBDA(RAND()),1+INDIRECT("A1"))',
  'LET(d,IF(IF(TRUE,IFERROR(SUM(RAND(),IF(RAND()<0.5,A1,A2)),A3),1)>2,A1,A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(IF(TRUE,IFERROR(SUM(IF(RAND()<0.5,A1,A2) A1:A3),0),1),A1,A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,IF(RAND()<0.5,A1,A3)),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,ıF(TRUE,A1,A2)),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(ſUM(RAND())<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,XFE1),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A1:A3),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,1:2),SUM(d:A4)+INDIRECT("A1"))',
  "LET(d,IF(RAND()<0.5,A2,'S'!A1),SUM(d:A4)+INDIRECT(\"A1\"))",
  'LET(d,IF(ABS(RAND())<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,RAND()+A1,SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,SUM(RAND(),A1),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,CHOOSE(IF(RAND()<0.5,1,2),A1,A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,RAND()),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IFERROR(RAND()),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,),SUM(d:A4)+INDIRECT("A1"))',
  'LET(e,0+INDIRECT("A1"),IF(RAND()<0.5,A1,A2))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+LET(g,IF(REDUCE(1,{100},RANDBETWEEN)<50,A1,A2),SUM(g:A4))+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),e,MAP({1},RAND),SUM(d:A4)+INDIRECT("A1"))',
  'LET(f,RANDBETWEEN,d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+LET(g,IF(REDUCE(1,{100},f)<50,A1,A2),SUM(g:A4))+INDIRECT("A1"))',
  'LET(MAX,REDUCE,d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+LET(g,IF(MAX(1,{100},RANDBETWEEN)<50,A1,A2),SUM(g:A4))+INDIRECT("A1"))',
  'LET(NA,RAND,d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+SUM(NA(),IF(NA()<0.5,A1,A2))+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+LAMBDA(NA,x,SUM(NA(),IF(NA()<0.5,A1,A2)))(RAND,1)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+LAMBDA(x,x)(1)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),e,randarray,SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IFERROR(1/(RAND()>0.5),A2:A3),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,LET(g,A1,g),A2),SUM(d:A4)+INDIRECT("A1"))',
  'LET(e,1*INDIRECT("A1"),d,IFERROR(1/(RAND()>0.5),A2),f,LET(g,A1,g),SUM(d:A4)+e+f)',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+IFNA(SUM(NA(),SORT(S!A1/0)),0)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<1,A2,A4),SUM(d:A4)+REDUCE(1,{1},SAMPLE)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<1,A2,A4),SUM(d:A4)+REDUCE(1,{1},LHS)+INDIRECT("A1"))',
  'LET(IF(RAND()<0.5,A1,A2),1,1+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+LEN("x")+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+S!A1)',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+z)',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+RAND())',
  'LET(d,IF(RAND()<0.5,A2,A3),e,{1,2},SUM(d:A4)+INDIRECT("A1"))',
  'LET(A1,IF(RAND()<0.5,A2,A3),SUM(A1:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),COUNT,RAND,RAND,1,ROWS,IF,IF,1,SUM(d:A4)+SUM(COUNT(),ROWS(COUNT()<0.5,A2,A3))+INDIRECT("A1"))',
  'LET(SUM,A1,d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),e,f,f,A1,SUM(d:A4)+e+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,d),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),e,e,SUM(d:A4)+e+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+COUNT(TRANSPOSE(1/0+#NUM!)))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+#SPILL!+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,#NAME?),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4, 0)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+SUM( A1))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+#NULL!)',
  'LET(d,IF(RAND()<0.5,A2,#DIV/0!),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,ı1),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+ſUM(A1))',
  'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+falſe)',
  'LET(d,IF(ʀAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1"))',
  'LET(d e,IF(RAND()<0.5,A2,A3),SUM(A2:A4)+INDIRECT("A1"))',
  'LET(d,IFERROR(1/(RAND()>0.5),CHOOSE(1,SUM,A2)),SUM(d:A4)+INDIRECT("A1"))',
];

// Wide enough that a scan rebuilding the bound names for every value takes many times the deadline.
const WIDE_BINDINGS = 16000;
const WIDE_DEADLINE_MS = 3000;

describe("a LET of many bindings", () => {
  it("is read in one pass over its names", () => {
    const formula = `LET(${Array.from({ length: WIDE_BINDINGS }, (_, at) => `v_${at},A1,`).join("")}d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1"))`;
    const started_ms = performance.now();
    const permitted = permits(formula);
    assert.deepEqual([permitted, performance.now() - started_ms < WIDE_DEADLINE_MS], [true, true]);
  });
});

describe("the cell scope a permitted LET enters", () => {
  // The permit widens the LET gates only; every other reader in the cell keeps the veto.
  it("holds decisions in LET bindings and nowhere else", () => {
    const enclosing = enterCellScope(false, false, true);
    const held = [mayHoldDecisions(), mayHoldLetDecisions()];
    leaveCellScope(enclosing);
    assert.deepEqual(held, [false, true]);
  });
});

describe("withLiteralIndirectsWritten", () => {
  it("writes each literal INDIRECT read by arithmetic as its reference", () =>
    [
      ['(1+INDIRECT("A1"))', "(1+A1)"],
      ['SUM(2*INDIRECT("$B$2"))-A1/INDIRECT("XFD1048576")+0', "SUM(2*$B$2)-A1/XFD1048576+0"],
      ['LET(x,0+INDIRECT("A1"),"INDIRECT(B1)"&x)', 'LET(x,0+A1,"INDIRECT(B1)"&x)'],
      ['(A1)-INDIRECT("A1"),"x"+INDIRECT("A2"))', '(A1)-A1,"x"+A2)'],
      ['1+indirect("a1")+Indirect("$b$2")+0', "1+a1+$b$2+0"],
    ].forEach(([formula = "", written]) => assert.equal(withLiteralIndirectsWritten(formula), written, formula)));

  it("refuses any other INDIRECT, and a formula with none", () =>
    NO_LITERAL_CALL.forEach((formula) => assert.equal(withLiteralIndirectsWritten(formula), null, formula)));

  it("refuses a literal INDIRECT read otherwise than by binary arithmetic", () =>
    NOT_READ_BY_ARITHMETIC.forEach((formula) => assert.equal(withLiteralIndirectsWritten(formula), null, formula)));
});

describe("letHoldsBesideLiteralIndirects", () => {
  it("permits a formula that is one LET beside literal INDIRECT calls", () =>
    [
      'LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1"))',
      '(LET(e,0+INDIRECT("A1"),SUM(e)))',
      'LET(e,1*INDIRECT("A1"),d,IFERROR(1/(RAND()>0.5),A2),f,A1,SUM(d:A4)+e+f)',
      'LET(d,IFS(RAND()<0.5,A1,TRUE,A2),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,if(RAND()<0.5,$A$2,LOG10),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A2),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A2,A3),e,d,f,e,SUM(f:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+#N/A)',
      'LET(d,IF(RAND()<0.5,A2,#n/a),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+indirect("a1"))',
      'LET(d,IF(RAND()<0.5, A2,A3),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")*2-INDIRECT("A2")/2+INDIRECT("A4")-1)',
      'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+COUNT(#N/A+INDIRECT("A1")))',
      'LET(_d.x,IF(RAND()^2<25%,A2,A3),SUM(_d.x:A4)+INDIRECT("A1")+("a"&"b"="ab"))',
      'LET(d,IF(RAND()+FALSE<0.5,A2,A3),SUM(d:A4)+false+INDIRECT("A1"))',
      'LET(d,IFNA(IFERROR(IF(RAND()<0.5,NA(),A1),A2),A3),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1")+("\\"="x"))',
    ].forEach((formula) => assert.equal(permits(formula), true, formula)));

  it("refuses a formula that is no LET whole", () =>
    ['LET(d,A1,d)+INDIRECT("A1")', '1+INDIRECT("A1")+LET(d,A1,d)', 'IF(TRUE,LET(d,A1,d+INDIRECT("A1")))', 'LET (d,A1,d+INDIRECT("A1"))'].forEach((formula) =>
      assert.equal(permits(formula), false, formula),
    ));

  it("refuses a formula drawing in its calculation or in more than one bound value, or beside INDIRECT", () =>
    DRAWING_ELSEWHERE.forEach((formula) => assert.equal(permits(formula), false, formula)));

  it("refuses a formula deeper than the evaluator reads before walking it, and admits one within it", () => {
    const catchers = (depth: number): string => `${"IFNA(".repeat(depth)}RAND()${",A1)".repeat(depth)}`;
    const shallow = "LET(d," + catchers(DEPTH_WITHIN) + ',SUM(d:A4)+INDIRECT("A1"))';
    const deep = "LET(d," + catchers(DEPTH_BEYOND) + ',SUM(d:A4)+INDIRECT("A1"))';
    const walked: string[] = [];
    const counting: PermitReader = { mayHold: () => true, isBuiltIn: (name) => walked.push(name) > 0 };
    const deepPermits = letHoldsBesideLiteralIndirects({ source: deep, resolved: deep, written: deep }, counting);
    assert.deepEqual([permits(shallow), deepPermits, walked], [true, false, []]);
  });

  it("refuses a formula with no INDIRECT, or one not literal", () =>
    ["LET(d,A1,d)", 'LET(d,A1,d+INDIRECT("A"&1))', "LET(d,A1,d+INDIRECT(B1))"].forEach((formula) => assert.equal(permits(formula), false, formula)));

  it("refuses a formula writing a defined name or table", () => {
    const source = 'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+r)';
    const resolved = 'LET(d,IF(RAND()<0.5,A2,A3),SUM(d:A4)+INDIRECT("A1")+A1)';
    assert.equal(letHoldsBesideLiteralIndirects({ source: resolved, resolved, written: resolved }, HOLDING), true);
    assert.equal(letHoldsBesideLiteralIndirects({ source: resolved.replace("+A1)", "+B2)"), resolved, written: resolved }, HOLDING), false);
    assert.equal(letHoldsBesideLiteralIndirects({ source, resolved, written: resolved }, HOLDING), false);
  });

  it("refuses where the written forms may not hold decisions, and hands both forms on", () => {
    const seen: string[][] = [];
    const forms = { source: 'LET(d,A1,d+INDIRECT("A1"))', resolved: 'LET(d,A1,d+INDIRECT("A1"))', written: 'LET(d,A1,d+INDIRECT("A2"))' };
    assert.equal(letHoldsBesideLiteralIndirects(forms, { ...HOLDING, mayHold: (excelForm, written) => seen.push([excelForm, written]) < 0 }), false);
    assert.deepEqual(seen, [["LET(d,A1,d+A1)", "LET(d,A1,d+A2)"]]);
    assert.equal(letHoldsBesideLiteralIndirects({ ...forms, written: "LET(d,A1,d+INDIRECT(B1))" }, HOLDING), false);
  });
});
