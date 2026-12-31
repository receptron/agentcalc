// A LAMBDA whose parameter is no valid name, never called (#1015). A choice LET binds to one, the name written nowhere
// after, reads as the valid twin: the calculation's reference still passes. Left uncalled it answers one error however it
// is reached: #CALC! for a plain parameter written as a cell, as Excel records; #NAME? for any other, as its LET form does.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { letWrittenInPlace } from "../../src/engine/unionCalls.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const [CALC, NAME] = ["#CALC!", "#NAME?"];
// The first draw below one half, the second past it.
const SCRIPT = [0.3, 0.8, 0.6];
// Each invalid LAMBDA beside a valid twin that differs only in its parameters' names.
const INVALID_AND_TWIN: readonly (readonly [string, string])[] = [
  ["LAMBDA(rc,1)", "LAMBDA(zz,1)"],
  ["LAMBDA([rc],1)", "LAMBDA([zz],1)"],
  ["LAMBDA([I1],1)", "LAMBDA([zi],1)"],
  ["LAMBDA(x,[rc],x)", "LAMBDA(x,[zz],x)"],
  ["LAMBDA(rc,A1)", "LAMBDA(zz,A1)"],
  ["LAMBDA(rc,(A1,B1))", "LAMBDA(zz,(A1,B1))"],
  ["LAMBDA(rc,Missing!A1)", "LAMBDA(zz,Missing!A1)"],
  ["LAMBDA(rc,RAND())", "LAMBDA(zz,RAND())"],
  ["LAMBDA(Missing!A1,1)", "LAMBDA(zm,1)"],
  ["LAMBDA((A1,B1),1)", "LAMBDA(zu,1)"],
  ["LAMBDA(TRUE,1)", "LAMBDA(zt,1)"],
  ["LAMBDA([TRUE],1)", "LAMBDA([zt],1)"],
];
// Choices decided without a draw: under a drawn decision a valid twin with an optional parameter, or a body naming a
// missing sheet, already reads otherwise than the invalid LAMBDA does, whether or not the name is written in.
const CHOICES = (lambda: string): string[] => [
  `IF(TRUE,${lambda},1)`,
  `IF(FALSE,1,${lambda})`,
  `IF(FALSE,${lambda},1)`,
  `CHOOSE(1,${lambda},A1)`,
  `LET(g,1,${lambda})`,
  `IFS(TRUE,${lambda})`,
];
// LETs binding the choice to f, with f written nowhere after it a LAMBDA bound to f would be written into.
const UNUSED_LETS = (choice: string): string[] => [
  `LET(f,${choice},A11)`,
  `LET(f,${choice},A1:A11)`,
  `LET(f,${choice},(A1,B1))`,
  `LET(f,${choice},LET(h,A11,h))`,
  `LET(d,RAND(),f,${choice},A11)`,
  `LET(f,${choice},g,A11,g)`,
  `LET(g,LAMBDA(x,f),f,${choice},A11)`,
  `LET(f,${choice},LET(f,2,A11))`,
  `LET(f,${choice},f,A11,f)`,
];
const READERS = (written: string): string[] => [
  `=${written}`,
  `=COUNT(${written})`,
  `=ISREF(${written})`,
  `=ROWS(${written})`,
  `=IFERROR(SUM(${written}),RAND())`,
  `=IF(FALSE,LAMBDA(rc,1),COUNT)(${written})`,
  `=AGGREGATE(9,6,RAND(),${written})`,
];

const shown = (value: CellValue): CellValue => (isSpreadsheetErrorValue(value) ? value.code : value);

/** What `formula` answers on the passed-reference sheet while RAND answers SCRIPT, and how many draws it took. */
const drawn = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws(SCRIPT, () => shown(answer(formula)));

// Answers and draws recorded from origin/main: the name used after its binding, perhaps through a LAMBDA bound before it
// and written into one bound after it, or written in where an older name answers the same text, so nothing can be written
// in its place; and such a LAMBDA a call answers, no choice.
const USED_AS_BEFORE: readonly (readonly [string, CellValue, number])[] = [
  ["=COUNT(LET(f,IF(TRUE,LAMBDA(rc,1),1),f))", 0, 0],
  ["=COUNT(LET(f,IF(TRUE,LAMBDA(rc,1),1),f(3)))", 0, 0],
  ["=ISREF(LET(f,IF(TRUE,LAMBDA(rc,1),1),IF(TRUE,A11,f)))", false, 0],
  ["=SUM(LET(g,LAMBDA(x,ABS(x)),ABS,IF(TRUE,LAMBDA(rc,1),1),h,LAMBDA(y,g(y)),h(3)))", "#CALC!", 0],
  ["=ISREF(LET(g,LAMBDA(x,f(x)),f,IF(TRUE,LAMBDA(rc,1),1),h,LAMBDA(y,g(y)),IFERROR(h(3),A11)))", false, 0],
  ["=SUM(LET(g,LAMBDA(x,ABS(x)),k,LAMBDA(x,LAMBDA(rc,1)),ABS,k(1),h,LAMBDA(y,g(y)),IF(h(3)=3,(A1,B1),RAND())))", "#CALC!", 0],
  ["=SUM(LET(g,LAMBDA(x,LAMBDA(rc,1)),f,g(1),d,RAND(),IF(FALSE,(A1,B1),d)))", 0.3, 1],
  ["=SUM(LET(F,LAMBDA(x,y,1),f,IF(TRUE,LAMBDA(rc,1),1),f(3)))", "#CALC!", 0],
  ["=ROW(LET(F,LAMBDA(x,y,1),f,IF(TRUE,LAMBDA(rc,1),1),g,ISERR(f(3)),IF(g,A11,A1)))", "#VALUE!", 0],
  ["=COUNT(LET(f,IF(TRUE,LAMBDA(rc,1),1),g,f,A11))", 1, 0],
];

describe("a choice LET binds to a LAMBDA with an invalid parameter, never used", () => {
  it("answers the issue's formulas as its valid twin does", () => {
    assert.deepEqual(drawn("=COUNT(LET(f,IF(TRUE,LAMBDA(rc,1),1),A11))"), { answer: 0, draws: 0 });
    assert.deepEqual(drawn("=ISREF(LET(f,IF(TRUE,LAMBDA(rc,1),1),A11))"), { answer: true, draws: 0 });
    assert.deepEqual(drawn("=IF(FALSE,LAMBDA(rc,1),COUNT)(LET(f,IF(TRUE,LAMBDA(rc,1),1),A11))"), { answer: 0, draws: 0 });
    ["COUNT", "ISREF"].forEach((reader) => {
      const formula = `=${reader}(LET(f,IF(RAND()<0.5,LAMBDA(rc,1),1),A11))`;
      assert.deepEqual(drawn(formula), drawn(formula.replace("rc", "zz")), formula);
    });
  });

  it("answers and draws as with the LAMBDA renamed valid", () => {
    INVALID_AND_TWIN.forEach(([invalid, twin]) =>
      CHOICES(invalid)
        .flatMap(UNUSED_LETS)
        .flatMap(READERS)
        .forEach((formula) => assert.deepEqual(drawn(formula), drawn(formula.replaceAll(invalid, twin)), formula)),
    );
  });

  it("reads each copy on its own: one a choice binds as its twin, one LET binds directly refused as before", () => {
    const formula = "=COUNT(LET(f,IF(TRUE,LAMBDA(rc,1),1),A11))+IFERROR(LET(k,LAMBDA(rc,1),2),9)";
    assert.deepEqual(drawn(formula), drawn(formula.replace("rc", "zz")), formula);
    const expanded = "=LET(g,LAMBDA(x,LAMBDA(rc,1)),COUNT(LET(f,IF(TRUE,g(1),1),A11))+IFERROR(LET(k,g(2),2),9))";
    assert.deepEqual(drawn(expanded), drawn(formula), expanded);
  });

  it("reads as before where the name is written after its binding", () => {
    USED_AS_BEFORE.forEach(([formula, expected, draws]) => assert.deepEqual(drawn(formula), { answer: expected, draws }, formula));
  });
});

describe("a LET written in place with a choice binding a LAMBDA with an invalid parameter", () => {
  // Every condition TRUE, anything else 1: a name left unbound still evaluates, so only the rule refuses it.
  const inPlace = (text: string): string | null =>
    letWrittenInPlace(text, (written) => (/^\s*TRUE\s*$/i.test(written) ? true : 1), { mayAnswerTable: () => false });

  it("writes the calculation in where the name is written nowhere after its binding", () => {
    assert.equal(inPlace("LET(f,IF(TRUE,LAMBDA(rc,1),1),A11)"), "A11");
    assert.equal(inPlace("LET(f,IF(TRUE,LAMBDA(zz,1),1),A11)"), "A11");
    assert.equal(inPlace("LET(f,IF(TRUE,LAMBDA(rc,1),1),g,A11,g)"), "A11");
    assert.equal(inPlace("LET(f,IF(TRUE,LAMBDA(rc,1),1),f,A11,f)"), "A11", "the name bound again stands for its later value");
  });

  it("writes nothing where the name is written after its binding, in a value bound or the calculation", () => {
    ["f", "f(3)", "SUM(f,1)", "g,f,A11", "g,ISERR(f),A11"].forEach((after) => assert.equal(inPlace(`LET(f,IF(TRUE,LAMBDA(rc,1),1),${after})`), null, after));
    assert.equal(inPlace("LET(f,LAMBDA(rc,1),A11)"), null, "a LAMBDA bound directly is refused, as LET refuses it");
    assert.equal(inPlace("LET(g,LAMBDA(x,f(x)),f,IF(TRUE,LAMBDA(rc,1),1),h,LAMBDA(y,g(y)),h(3))"), null, "written in through g");
  });
});

describe("an uncalled LAMBDA with an invalid parameter", () => {
  const reached = (params: string): string[] => [
    `=LAMBDA(${params},1)`,
    `=IF(TRUE,LAMBDA(${params},1),1)`,
    `=ROWS(IF(TRUE,LAMBDA(${params},1),1))`,
    `=ROWS(LAMBDA(${params},1))`,
    `=CHOOSE(2,1,LAMBDA(${params},1))`,
  ];

  it("is #CALC! for a plain parameter written as a cell, however it is reached, as Excel records for LAMBDA(B1,x)", () => {
    ["rc", "I1", "ı1", "x,rc"].forEach((params) => reached(params).forEach((formula) => assert.equal(drawn(formula).answer, CALC, formula)));
  });

  it("is #NAME? for any other invalid parameter, however it is reached, as its LET form is", () => {
    ["[rc]", "[I1]", "x,[rc]", "TRUE", "[TRUE]", "1", "(A1,B1)"].forEach((params) => {
      reached(params).forEach((formula) => assert.equal(drawn(formula).answer, NAME, formula));
      assert.equal(drawn(`=LET(f,LAMBDA(${params},1),f)`).answer, NAME, params);
    });
  });
});
