// A drawing IFERROR or IFNA beside ':' whose first argument is a drawn pick (an IF, IFS, CHOOSE or SWITCH of cells,
// written values and values) passes the cell it picks, in the form passedReference.ts permits (#989); any other drawing
// first is read as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { directlyPassed, type PassingReader } from "../../src/engine/passedReference.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { answersValueByGrammar } from "../../src/engine/valueGrammar.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { DIV_ZERO_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";
import { takesChoiceArguments } from "../../src/engine/answeredReferences.ts";

// Cells and calculations as the stub answers them; a drawn pick's deciding arguments answer as written here.
const STUB_VALUES: Readonly<Record<string, FormulaValue>> = {
  B2: 12,
  C3: 23,
  A11: BLANK_ELEMENT,
  F8: DIV_ZERO_ERROR,
  "C3:C4": [[23], [BLANK_ELEMENT]],
  "1/0": DIV_ZERO_ERROR,
  "NA()": NA_ERROR,
  "5": 5,
  "RAND()<0.5": true,
  "RAND()>0.5": false,
  "RANDBETWEEN(1,2)": 2,
  TRUE: true,
  "1": 1,
  "RANDARRAY(2)<0.5": [[true], [false]],
};
const pickEvaluate = (text: string): FormulaValue => STUB_VALUES[text.trim()] ?? 0;
const PICK_READER: PassingReader = {
  evaluateKeepingTables: pickEvaluate,
  takesLetArguments: () => true,
  letReference: () => null,
  namesMissingSheet: (text) => text.startsWith("Missing!"),
  answersAlike: (text) => !text.includes("RAND"),
  answersValue: (text) => answersValueByGrammar(text, (name) => functionRegistry.isBuiltIn(name)),
  readsAnewAhead: true,
  readsValueAhead: true,
  readsPicksAhead: true,
  takesChoiceArguments,
  liftsOverTable: () => false,
  // C3:C4 holds only written values.
  holdsWrittenValues: (text) => text.trim() === "C3:C4",
  widened: (reference) => reference,
  passesErrors: false,
  passesCalculatedErrors: false,
  passesDecidedErrors: false,
  passesPlainLetsUnread: false,
};

describe("directlyPassed with a drawn pick for a first argument", () => {
  const reader = PICK_READER;

  it("passes the cell a drawn IF, IFS, CHOOSE or SWITCH picks where the call does not catch it", () => {
    assert.equal(directlyPassed("IFERROR(IF(RAND()>0.5,1/0,B2),C3)", reader), "B2");
    assert.equal(directlyPassed("IFNA(IF(RAND()>0.5,NA(),B2),C3)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(IFS(RAND()>0.5,C3,TRUE,B2),C3)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(CHOOSE(RANDBETWEEN(1,2),1/0,B2),C3)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(SWITCH(RANDBETWEEN(1,2),1,1/0,B2),C3)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(IF(RAND()>0.5,1/0,(B2)),C3)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(IF(RAND()<0.5,IF(RAND()>0.5,1/0,A11),1/0),C3)", reader), "A11");
    assert.equal(directlyPassed("IFNA(IF(RAND()<0.5,F8,B2),C3)", reader), "F8");
    assert.equal(directlyPassed("IFERROR(IF(RAND()>0.5,1/0,IF(TRUE,B2,C3)),C3)", reader), "B2");
  });

  it("passes the fallback where the call catches the value a drawn pick picks", () => {
    assert.equal(directlyPassed("IFERROR(IF(RAND()<0.5,1/0,B2),C3)", reader), "C3");
    assert.equal(directlyPassed("IFERROR(IF(RAND()<0.5,F8,B2),C3)", reader), "C3");
    assert.equal(directlyPassed("IFNA(IF(RAND()<0.5,NA(),B2), C3 )", reader), "C3");
  });

  it("passes the error a range end answers for a value a drawn pick picks and the call does not catch", () => {
    assert.equal(directlyPassed("IFERROR(IF(RAND()<0.5,5,B2),C3)", reader), "#VALUE!");
    assert.equal(directlyPassed("IFNA(IF(RAND()<0.5,1/0,B2),C3)", reader), "#DIV/0!");
    assert.equal(directlyPassed("IFERROR(IF(RAND()<0.5,Missing!A1,B2),C3)", reader), "#VALUE!");
    assert.equal(directlyPassed("IFERROR(IF(RAND()<0.5,1/0,B2),F8)", reader), "#DIV/0!");
    assert.equal(directlyPassed("IFERROR(IF(RAND()>0.5,1/0),C3)", reader), "#VALUE!");
    assert.equal(directlyPassed("IFERROR(IF(RANDARRAY(2)<0.5,B2,C3),C3)", reader), "#VALUE!");
  });

  it("reads each deciding argument once, then the argument picked alone", () => {
    const read: string[] = [];
    const recording = { ...reader, evaluateKeepingTables: (text: string) => (read.push(text.trim()), pickEvaluate(text)) };
    assert.equal(directlyPassed("IFERROR(IF(RAND()>0.5,1/0,B2),C3)", recording), "B2");
    assert.deepEqual(read, ["RAND()>0.5", "B2"]);
    read.length = 0;
    assert.equal(directlyPassed("IFERROR(IF(RAND()<0.5,1/0,B2),C3)", recording), "C3");
    assert.deepEqual(read, ["RAND()<0.5", "1/0", "C3"]);
    read.length = 0;
    assert.equal(directlyPassed("IFNA(CHOOSE(RAND(),B2),C3)", recording), "#VALUE!");
    assert.deepEqual(read, ["RAND()"]);
  });
});

describe("directlyPassed with a drawing first that is no pick, or one held back", () => {
  const reader = PICK_READER;

  it("reads a drawing first that is no pick as one value, as before, and nothing beside a range fallback", () => {
    const read: string[] = [];
    const recording = { ...reader, evaluateKeepingTables: (text: string) => (read.push(text.trim()), pickEvaluate(text)) };
    const firsts = [
      "IF(RAND()>0.5,1/0,B2:C3)",
      "IF(RAND()>0.5,1/0,INDEX(B2:C3,1))",
      "IF(RAND()>0.5,1/0,Name)",
      "OFFSET(B2,RAND(),0)",
      'INDIRECT("B"&RANDBETWEEN(1,2))',
      "LET(x,RAND(),IF(x>0.5,1/0,B2))",
    ];
    firsts.forEach((first) => {
      read.length = 0;
      assert.equal(directlyPassed(`IFERROR(${first},C3)`, recording), "#VALUE!", first);
      assert.deepEqual(read, [first], first);
      read.length = 0;
      assert.equal(directlyPassed(`IFERROR(${first},C3:C4)`, recording), null, first);
      assert.deepEqual(read, [], first);
    });
  });

  it("reads nothing for a drawing pick held back or lifted over a table", () => {
    const read: string[] = [];
    const recording = { ...reader, evaluateKeepingTables: (text: string) => (read.push(text.trim()), pickEvaluate(text)) };
    const heldBack = { ...recording, readsAnewAhead: false, readsValueAhead: false, readsPicksAhead: false };
    const lifted = { ...recording, liftsOverTable: () => true };
    ["IFERROR(IF(RAND()>0.5,1/0,B2),C3)", "IFERROR(IF(RAND()>0.5,1/0,B2),C3:C4)"].forEach((text) => {
      assert.equal(directlyPassed(text, heldBack), null, text);
      assert.equal(directlyPassed(text, lifted), null, text);
    });
    assert.deepEqual(read, []);
  });

  it("passes nothing for a pick answering alike that may answer a reference, read as before", () => {
    assert.equal(directlyPassed("IFERROR(IF(TRUE,1/0,B2),C3)", reader), null);
  });
});

describe("directlyPassed with a drawn pick it may not decide ahead", () => {
  it("reads a pick as one value where it may not be decided ahead or takes a count its function does not, and nothing beside a range fallback", () => {
    const read: string[] = [];
    const recording = { ...PICK_READER, evaluateKeepingTables: (text: string) => (read.push(text.trim()), pickEvaluate(text)) };
    const cases: [string, PassingReader][] = [
      ["IF(RAND()>0.5,1/0,B2)", { ...recording, readsPicksAhead: false }],
      ["IF(RAND()>0.5,1/0,B2,C3)", recording],
      ["IFS(RAND()>0.5,B2,C3)", recording],
      ["SWITCH(RANDBETWEEN(1,2),B2)", recording],
    ];
    ["IF(RAND()<0.5,1/0,B2)", "IF(RAND()>0.5,1/0,B2)", "CHOOSE(RAND(),B2)"].forEach((first) => {
      assert.equal(directlyPassed(`IFNA(${first},C3:C4)`, recording), null, first);
    });
    cases.forEach(([first, passing]) => {
      read.length = 0;
      assert.equal(directlyPassed(`IFERROR(${first},C3)`, passing), "#VALUE!", first);
      assert.deepEqual(read, [first], first);
      read.length = 0;
      assert.equal(directlyPassed(`IFERROR(${first},C3:C4)`, passing), null, first);
      assert.deepEqual(read, [], first);
    });
  });
});
