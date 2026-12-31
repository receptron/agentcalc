// Where a cell's LET bindings may hold drawn decisions beside INDIRECT calls (literalIndirectPermit.ts), both ways.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { letHoldsBesideLiteralIndirects, withLiteralIndirectsWritten, type PermitReader } from "../../src/engine/literalIndirectPermit.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
// The engine registers the built-in functions the registry answers for.
import "../../src/engine/index.ts";

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
/** A reader by which every reading may hold decisions. */
const HOLDING: PermitReader = { mayHold: () => true, isBuiltIn };

/** Whether a formula as written (no name or table) permits, every reading of it allowed to hold decisions. */
const permits = (formula: string): boolean => letHoldsBesideLiteralIndirects({ source: formula, resolved: formula, written: formula }, HOLDING);

describe("withLiteralIndirectsWritten", () => {
  it("writes each literal INDIRECT read by arithmetic as its reference", () =>
    [
      ['(1+INDIRECT("A1"))', "(1+A1)"],
      ['SUM(2*INDIRECT("$B$2:c3"))-A1/INDIRECT("XFD1048576")+0', "SUM(2*$B$2:c3)-A1/XFD1048576+0"],
      ['LET(x,0+INDIRECT("A1"),"INDIRECT(B1)"&x)', 'LET(x,0+A1,"INDIRECT(B1)"&x)'],
      ['(A1)-INDIRECT("A1"),"x"+INDIRECT("A2"))', '(A1)-A1,"x"+A2)'],
    ].forEach(([formula = "", written]) => assert.equal(withLiteralIndirectsWritten(formula), written, formula)));

  it("refuses any other INDIRECT, and a formula with none", () =>
    [
      "SUM(A1)",
      '"INDIRECT(""A1"")"',
      '1+INDIRECT("A1")+INDIRECT(B1)',
      '1+INDIRECT("A"&1)',
      '1+INDIRECT("A1",TRUE)',
      '1+INDIRECT ("A1")',
      '1+INDIRECT( "A1")',
      '1+INDIRECT("A1" )',
      '1+INDIRECT("Sheet2!A1")',
      "1+INDIRECT(\"'S'!A1\")",
      '1+INDIRECT("XFE1")',
      '1+INDIRECT("A0")',
      '1+INDIRECT("A1:B")',
      '1+INDIRECT("A:A")',
      '1+INDIRECT("1:1")',
      '1+INDIRECT("R1C1")',
      '1+INDIRECT("name")',
      '1+INDIRECT("")',
      "MAP(A1,INDIRECT)",
      '1+ıNDIRECT("A1")',
      '1+INDIRECT("A1")+ıNDIRECT("A1")',
      '1+INDIRECT("A1"',
    ].forEach((formula) => assert.equal(withLiteralIndirectsWritten(formula), null, formula)));

  it("refuses a literal INDIRECT read otherwise than by binary arithmetic", () =>
    [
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
      '{1,2}+INDIRECT("A1")+0',
      '1%+INDIRECT("A1")+0',
      '(1) +INDIRECT("A1")+0',
      '(1)+ INDIRECT("A1")+0',
    ].forEach((formula) => assert.equal(withLiteralIndirectsWritten(formula), null, formula)));
});

describe("letHoldsBesideLiteralIndirects", () => {
  it("permits a formula that is one LET beside literal INDIRECT calls", () =>
    [
      'LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1"))',
      '(LET(e,0+INDIRECT("A1:A2"),SUM(e)))',
      'LET(e,1*INDIRECT("A1"),d,IFERROR(1/(RAND()>0.5),A2),f,LET(g,A1,g),SUM(d:A4)+e+f)',
      'LET(d,IFS(RAND()<0.5,A1,TRUE,A2),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,if(RAND()<0.5,$A$2,LOG10),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IF(RAND()<0.5,A1,A2),SUM(d:A4)+INDIRECT("A1")+LEN("\\"))',
    ].forEach((formula) => assert.equal(permits(formula), true, formula)));

  it("refuses a formula that is no LET whole", () =>
    ['LET(d,A1,d)+INDIRECT("A1")', '1+INDIRECT("A1")+LET(d,A1,d)', 'IF(TRUE,LET(d,A1,d+INDIRECT("A1")))', 'LET (d,A1,d+INDIRECT("A1"))'].forEach((formula) =>
      assert.equal(permits(formula), false, formula),
    ));

  it("refuses a formula drawing in its calculation or in more than one bound value, or beside INDIRECT", () =>
    [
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
      'LET(d,IF(RAND()<0.5,LET(g,A1,g),A2),SUM(d:A4)+INDIRECT("A1"))',
      'LET(d,IFERROR(1/(RAND()>0.5),CHOOSE(1,SUM,A2)),SUM(d:A4)+INDIRECT("A1"))',
    ].forEach((formula) => assert.equal(permits(formula), false, formula)));

  it("refuses a formula with no INDIRECT, or one not literal", () =>
    ["LET(d,A1,d)", 'LET(d,A1,d+INDIRECT("A"&1))', "LET(d,A1,d+INDIRECT(B1))"].forEach((formula) => assert.equal(permits(formula), false, formula)));

  it("refuses a formula writing a defined name or table", () =>
    assert.equal(
      letHoldsBesideLiteralIndirects({ source: "LET(d,A1,d+r)", resolved: 'LET(d,A1,d+INDIRECT("A1"))', written: 'LET(d,A1,d+INDIRECT("A1"))' }, HOLDING),
      false,
    ));

  it("refuses where the written forms may not hold decisions, and hands both forms on", () => {
    const seen: string[][] = [];
    const forms = { source: 'LET(d,A1,d+INDIRECT("A1"))', resolved: 'LET(d,A1,d+INDIRECT("A1"))', written: 'LET(d,A1,d+INDIRECT("A2"))' };
    assert.equal(letHoldsBesideLiteralIndirects(forms, { ...HOLDING, mayHold: (excelForm, written) => seen.push([excelForm, written]) < 0 }), false);
    assert.deepEqual(seen, [["LET(d,A1,d+A1)", "LET(d,A1,d+A2)"]]);
    assert.equal(letHoldsBesideLiteralIndirects({ ...forms, written: "LET(d,A1,d+INDIRECT(B1))" }, HOLDING), false);
  });
});
