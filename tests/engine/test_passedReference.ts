// IFERROR, IFNA and LET written directly beside the range operator answer the reference they pass through, in the
// forms passedReference.ts permits; any other form, a nest included, answers as on main (#277). The generated
// check: a permitted call around a cell, beside `:`, answers as the cell written directly. Rerun with
// PASSED_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { directlyPassed, passedThrough, passesDirectly, type PassingReader } from "../../src/engine/passedReference.ts";
import { holdsBracketedRangeOperand } from "../../src/engine/groupedRangeEnd.ts";
import { resolveChoiceRanges } from "../../src/engine/choiceRanges.ts";
import type { EvaluatorContext } from "../../src/engine/evaluatorContext.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { isPlainReference, plainLetReference } from "../../src/engine/plainLetReference.ts";
import { answersAgree, answersAgreeErrorsIncluded } from "../../src/engine/answersAgree.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { NA_ERROR, DIV_ZERO_ERROR, NUM_ERROR, SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";
import { A1_B2, A1_C3, B2_A11, GRID, ROWS, answer, engineValues, expectAnswers } from "./passedReferenceSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { answersValueByGrammar } from "../../src/engine/valueGrammar.ts";
import { takesChoiceArguments } from "../../src/engine/answeredReferences.ts";

const LET_MOST_ARGUMENTS = functionRegistry.get("LET")?.maxArgs ?? 0;
// Each pair is a name and its value; the last argument is the calculation.
const LET_MOST_PAIRS = (LET_MOST_ARGUMENTS - 1) / 2;
const pairsOf = (count: number): string => Array.from({ length: count }, (_, at) => `var_${at},B${at + 1}`).join(",");
const takes = (count: number): boolean => count <= LET_MOST_ARGUMENTS;

// B2 a number, A11 blank, E8 #N/A and F8 #DIV/0!, as engineValues has them; a LET answers what its plain reference does unless written to disagree.
// A calculated first argument answers its error or value; one calling RAND draws.
const STUB_CELLS: Readonly<Record<string, FormulaValue>> = {
  B2: 12,
  A11: BLANK_ELEMENT,
  C3: 23,
  E8: NA_ERROR,
  F8: DIV_ZERO_ERROR,
  "B2:C3": [[12, 13]],
  "C3:C4": [[23], [BLANK_ELEMENT]],
  "E8:E9": [[NA_ERROR], [7]],
  "1/0": DIV_ZERO_ERROR,
  "B2/0": DIV_ZERO_ERROR,
  "SQRT(-1)": NUM_ERROR,
  "B2*2": 24,
  "NA()": NA_ERROR,
  "RAND()/0": DIV_ZERO_ERROR,
  "RAND()": 0.5,
  "RANDARRAY(2)/0": [[DIV_ZERO_ERROR], [DIV_ZERO_ERROR]],
  "LET(x,IF(TRUE,A11,B2),x)": BLANK_ELEMENT,
};
// The reference a LET deciding a choice answers, as answeredReferences.ts reads it; the first answers what A11 does.
const WRITTEN_LET_REFERENCES: Readonly<Record<string, string>> = {
  "LET(x,IF(TRUE,A11,B2),x)": "A11",
  "LET(DISAGREE,IF(TRUE,B2),DISAGREE)": "B2",
};
const stubEvaluate = (text: string): FormulaValue => {
  const passed = text.includes("DISAGREE") ? null : plainLetReference(text, takes);
  return STUB_CELLS[(passed ?? text).trim()] ?? 0;
};
const STUB_READER: PassingReader = {
  evaluateKeepingTables: stubEvaluate,
  takesLetArguments: takes,
  letReference: (text) => WRITTEN_LET_REFERENCES[text] ?? null,
  namesMissingSheet: (text) => text.startsWith("Missing!"),
  answersAlike: (text) => !text.includes("RAND"),
  answersValue: (text) => answersValueByGrammar(text, (name) => functionRegistry.isBuiltIn(name)),
  readsAnewAhead: true,
  readsValueAhead: true,
  readsPicksAhead: true,
  takesChoiceArguments,
  liftsOverTable: () => false,
  // C3:C4 and E8:E9 hold only written values; B2:C3 holds a formula.
  holdsWrittenValues: (text) => ["C3:C4", "E8:E9"].includes(text.trim()),
  passesErrors: true,
  passesPlainLetsUnread: false,
};
const chooserValue = (text: string): FormulaValue => (text === "TRUE" ? true : 0);

describe("directlyPassed", () => {
  const reader = STUB_READER;

  it("passes IFERROR's and IFNA's first argument, a plain cell holding no error", () => {
    assert.equal(directlyPassed("IFERROR(B2,1)", reader), "B2");
    assert.equal(directlyPassed("IFNA( B2 ,1)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(A11,C3)", reader), "A11");
    assert.equal(directlyPassed("(IFERROR(B2,1))", reader), "B2");
  });

  it("passes nothing when IFERROR's or IFNA's first argument answers a table", () => {
    const tableReader: PassingReader = { ...reader, evaluateKeepingTables: (text) => (text.trim() === "B2" ? [[12]] : stubEvaluate(text)) };
    assert.equal(directlyPassed("IFERROR(B2,1)", tableReader), null);
    assert.equal(directlyPassed("IFNA(B2,1)", tableReader), null);
  });

  it("passes the second argument, a plain reference, when the first's error is the one caught, its cells unread", () => {
    const read: string[] = [];
    const recording = { ...reader, evaluateKeepingTables: (text: string) => (read.push(text.trim()), stubEvaluate(text)) };
    assert.equal(directlyPassed("IFERROR(F8,C3)", reader), "C3");
    assert.equal(directlyPassed("IFNA(E8,C3)", reader), "C3");
    assert.equal(directlyPassed("IFERROR(F8,B2:C3)", reader), "B2:C3");
    assert.equal(directlyPassed("IFERROR(F8,E8)", recording), "E8");
    assert.equal(directlyPassed("IFNA(E8,E8:E9)", recording), "E8:E9");
    assert.deepEqual(read, ["F8", "E8"]);
    assert.equal(directlyPassed("IFERROR(F8,1)", reader), null);
    assert.equal(directlyPassed("IFERROR(F8,)", reader), null);
  });

  it("passes the first, a plain cell, whose error the call does not catch", () => {
    assert.equal(directlyPassed("IFNA(F8,C3)", reader), "F8");
    assert.equal(directlyPassed("IFNA(F8,1)", reader), "F8");
  });

  it("passes LET's plain reference when the LET answers what it does", () => {
    assert.equal(directlyPassed("LET(x,B2,x)", reader), "B2");
    assert.equal(directlyPassed("LET(x,B2,y,x,y)", reader), "B2");
    assert.equal(directlyPassed("LET(DISAGREE,B2,C3)", reader), null);
    assert.equal(directlyPassed("LET(x,F8,x)", reader), "F8");
    assert.equal(directlyPassed("LET(x,E8:E9,x)", reader), "E8:E9");
  });

  it("passes LET's plain reference unread where the reader permits it, and reads any other LET as before", () => {
    const unread: PassingReader = { ...reader, passesPlainLetsUnread: true, evaluateKeepingTables: () => assert.fail("read") };
    assert.equal(directlyPassed("LET(x,B2,x)", unread), "B2");
    assert.equal(directlyPassed("LET(x,B2,y,x,y)", unread), "B2");
    assert.equal(directlyPassed("LET(DISAGREE,B2,C3)", unread), "C3");
    assert.equal(directlyPassed("LET(x,F8,x)", unread), "F8");
    assert.throws(() => directlyPassed("LET(x,IF(TRUE,A11,B2),x)", unread), /read/);
    assert.equal(directlyPassed("LET(x,1,B2)", unread), null);
  });

  it("passes the reference a LET answers with its choices decided, when the LET answers what it does", () => {
    assert.equal(directlyPassed("LET(x,IF(TRUE,A11,B2),x)", reader), "A11");
    assert.equal(directlyPassed("LET(DISAGREE,IF(TRUE,B2),DISAGREE)", reader), null);
    assert.equal(directlyPassed("LET(x,IF(TRUE,B2),x+1)", reader), null);
  });

  it("passes nothing for any other form", () => {
    [
      "IFERROR(B2:C3,1)",
      "IFERROR(B2:B2,1)",
      "IFERROR((B2),1)",
      "IFERROR(IF(TRUE,B2),1)",
      "IFERROR(B2)",
      "IFNA(B2,1,2)",
      "IFERROR(Missing!B2,C3)",
      "IFERROR(B2,Missing!A1)",
      "LET(x,Missing!A1,y,B2,y)",
      "LET(x,1,B2)",
      "IF(TRUE,B2,C3)",
      "B2",
      "",
    ].forEach((text) => assert.equal(directlyPassed(text, reader), null, text));
  });
});

describe("directlyPassed with a calculated first argument", () => {
  const reader = STUB_READER;

  it("passes the second argument, a plain reference holding no error, when a drawn first argument is caught", () => {
    assert.equal(directlyPassed("IFERROR(RAND()/0,B2)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(RAND()/0,A11)", reader), "A11");
    assert.equal(directlyPassed("IFERROR(RAND()/0, B2 )", reader), "B2");
  });

  it("passes the second argument when a first argument answering a value by its grammar is caught", () => {
    assert.equal(directlyPassed("IFERROR(1/0,B2)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(B2/0,A11)", reader), "A11");
    assert.equal(directlyPassed("IFNA(NA(),B2)", reader), "B2");
    assert.equal(directlyPassed("IFERROR(SQRT(-1),B2)", reader), "B2");
  });

  it("passes the error a range end answers for a first argument answering a value it does not pass on", () => {
    assert.equal(directlyPassed("IFERROR(B2*2,C3)", reader), "#VALUE!");
    assert.equal(directlyPassed("IFNA(1/0,B2)", reader), "#DIV/0!");
    assert.equal(directlyPassed("IFERROR(1/0,F8)", reader), "#DIV/0!");
  });

  it("passes nothing for a first argument answering alike that may answer a reference, or a fallback that is no plain cell", () => {
    [
      "IFERROR(IF(TRUE,F8),B2)",
      "IFERROR(INDEX(F8,1),B2)",
      "IFERROR(+F8,B2)",
      "IFERROR(Name,B2)",
      "IFERROR(1/0,1)",
      "IFERROR(RAND()/0,1)",
      "IFERROR(RAND()/0,Missing!A1)",
      "IFERROR(RAND()/0,B2,C3)",
      "IFERROR(RAND()/0,B2:C3)",
      "IFERROR(1/0,B2:C3)",
    ].forEach((text) => assert.equal(directlyPassed(text, reader), null, text));
  });

  it("passes the error a range end answers for a drawn first argument it does not pass on", () => {
    assert.equal(directlyPassed("IFNA(RAND()/0,B2)", reader), "#DIV/0!");
    assert.equal(directlyPassed("IFERROR(RAND(),B2)", reader), "#VALUE!");
    assert.equal(directlyPassed("IFERROR(RAND()/0,E8)", reader), "#N/A");
    assert.equal(directlyPassed("IFERROR(RAND()/0,F8)", reader), "#DIV/0!");
    assert.equal(directlyPassed("IFERROR(RANDARRAY(2)/0,B2)", reader), "#VALUE!");
  });

  it("passes nothing where the call stands in an argument read only when needed, or is lifted over a table", () => {
    const heldBack = { ...reader, readsAnewAhead: false, readsValueAhead: false, readsPicksAhead: false };
    const lifted = { ...reader, liftsOverTable: (text: string) => text.includes("RANDARRAY") };
    ["IFERROR(RAND()/0,B2)", "IFNA(RAND()/0,B2)", "IFERROR(RAND(),B2)", "IFERROR(1/0,B2)"].forEach((text) =>
      assert.equal(directlyPassed(text, heldBack), null, text),
    );
    ["IFERROR(RANDARRAY(2)/0,B2)", "IFNA(RANDARRAY(1)/0,B2)"].forEach((text) => assert.equal(directlyPassed(text, lifted), null, text));
    assert.equal(directlyPassed("IFERROR(RAND()/0,B2)", lifted), "B2");
  });

  it("passes nothing for a first answering a value where the call stands in a call refused for its argument count", () => {
    const refused = { ...reader, readsValueAhead: false, readsPicksAhead: false };
    ["IFERROR(1/0,B2)", "IFNA(NA(),B2)", "IFERROR(SQRT(-1),B2)"].forEach((text) => assert.equal(directlyPassed(text, refused), null, text));
    assert.equal(directlyPassed("IFERROR(RAND()/0,B2)", refused), "B2");
  });

  it("reads the fallback once, an erroneous one included", () => {
    const read: string[] = [];
    const recording = { ...reader, evaluateKeepingTables: (text: string) => (read.push(text.trim()), stubEvaluate(text)) };
    assert.equal(directlyPassed("IFERROR(RAND()/0,E8)", recording), "#N/A");
    assert.deepEqual(read, ["RAND()/0", "E8"]);
  });
});

describe("directlyPassed where the cell's formula does not permit passing an error", () => {
  const strict = { ...STUB_READER, passesErrors: false };

  it("passes a plain first cell, its fallback or a plain LET only where its cells hold no error, as before", () => {
    const read: string[] = [];
    const recording = { ...strict, evaluateKeepingTables: (text: string) => (read.push(text.trim()), stubEvaluate(text)) };
    assert.equal(directlyPassed("IFNA(F8,C3)", strict), null);
    assert.equal(directlyPassed("IFERROR(F8,E8)", recording), null);
    assert.deepEqual(read, ["F8", "E8"]);
    assert.equal(directlyPassed("LET(x,F8,x)", strict), null);
    assert.equal(directlyPassed("IFERROR(F8,C3)", strict), "C3");
    assert.equal(directlyPassed("LET(x,B2,x)", strict), "B2");
  });
});

describe("directlyPassed with a name spaced from its bracket", () => {
  const reader = STUB_READER;

  it("passes nothing for a name spaced from its bracket, which the evaluator reads as no call", () => {
    ["IFERROR (F8,C3)", "IFNA (F8,C3)", "LET (x,F8,x)", "(LET (x,B2,x))", "IFERROR (1/0,E8)"].forEach((text) =>
      assert.equal(directlyPassed(text, reader), null, text),
    );
  });
});

describe("directlyPassed with a fallback of several cells", () => {
  const reader = STUB_READER;

  it("passes a fallback of several written values where the call catches a calculated first argument", () => {
    assert.equal(directlyPassed("IFERROR(1/0,C3:C4)", reader), "C3:C4");
    assert.equal(directlyPassed("IFNA(NA(), C3:C4 )", reader), "C3:C4");
    assert.equal(directlyPassed("IFERROR(RAND()/0,C3:C4)", reader), "C3:C4");
    assert.equal(directlyPassed("IFERROR(SQRT(-1),C3:C4)", reader), "C3:C4");
  });

  it("passes the error a range end answers where the call does not catch a first argument beside several written values", () => {
    assert.equal(directlyPassed("IFNA(1/0,C3:C4)", reader), "#DIV/0!");
    assert.equal(directlyPassed("IFERROR(RAND(),C3:C4)", reader), "#VALUE!");
    assert.equal(directlyPassed("IFERROR(B2*2,C3:C4)", reader), "#VALUE!");
  });

  it("reads a fallback of several cells before the first and passes nothing, the first unread, where it holds an error", () => {
    const read: string[] = [];
    const recording = { ...reader, evaluateKeepingTables: (text: string) => (read.push(text.trim()), stubEvaluate(text)) };
    assert.equal(directlyPassed("IFERROR(RAND()/0,E8:E9)", recording), null);
    assert.deepEqual(read, ["E8:E9"]);
    read.length = 0;
    assert.equal(directlyPassed("IFERROR(RAND()/0,C3:C4)", recording), "C3:C4");
    assert.deepEqual(read, ["C3:C4", "RAND()/0"]);
    read.length = 0;
    assert.equal(directlyPassed("IFERROR(RAND(),C3:C4)", recording), "#VALUE!");
    assert.deepEqual(read, ["C3:C4", "RAND()"]);
  });

  it("reads nothing for a fallback of several cells not admitted as written values, or where the first may not be read ahead", () => {
    const read: string[] = [];
    const recording = { ...reader, evaluateKeepingTables: (text: string) => (read.push(text.trim()), stubEvaluate(text)) };
    const heldBack = { ...recording, readsAnewAhead: false, readsValueAhead: false, readsPicksAhead: false };
    const lifted = { ...recording, liftsOverTable: () => true };
    assert.equal(directlyPassed("IFERROR(1/0,B2:C3)", recording), null);
    assert.equal(directlyPassed("IFERROR(1/0,Sheet2!C3:C4)", recording), null);
    assert.equal(directlyPassed("IFERROR(RAND()/0,C3:C4)", heldBack), null);
    assert.equal(directlyPassed("IFERROR(1/0,C3:C4)", lifted), null);
    assert.equal(directlyPassed("IFERROR(IF(TRUE,F8),C3:C4)", recording), null);
    assert.equal(directlyPassed("IFERROR(IF(RAND()>=0,B2,C3),C3:C4)", recording), null);
    assert.equal(directlyPassed("IFNA(CHOOSE(RAND(),B2),C3:C4)", recording), null);
    assert.equal(directlyPassed("IFERROR(B2,C3:C4,1)", recording), null);
    assert.deepEqual(read, []);
  });
});

describe("passedThrough", () => {
  it("reads IFERROR, IFNA and LET by the permitted forms alone, and any other call as on main", () => {
    assert.equal(passedThrough("IFERROR(B2,1)", STUB_READER, chooserValue), "B2");
    assert.equal(passedThrough("IFERROR(IF(TRUE,B2),1)", STUB_READER, chooserValue), null);
    assert.equal(passedThrough("IF(TRUE,B2,C3)", STUB_READER, chooserValue), "B2");
    assert.equal(passedThrough("IF(TRUE,IFERROR(B2,1),C3)", STUB_READER, chooserValue), "IFERROR(B2,1)");
    assert.equal(
      passedThrough("CHOOSE(2,B1,LET(x,B2,x))", STUB_READER, () => 2),
      "LET(x,B2,x)",
    );
  });

  it("tells the calls read by the permitted forms", () => {
    ["IFERROR(B2,1)", "IFNA(B2,1)", "LET(x,B2,x)", "(LET(x,B2,x))"].forEach((text) => assert.equal(passesDirectly(text), true, text));
    ["IF(TRUE,B2)", "SUM(B2)", "B2", ""].forEach((text) => assert.equal(passesDirectly(text), false, text));
  });
});

describe("plainLetReference", () => {
  it("passes a plain reference through names bound to plain references, shadowing included", () => {
    assert.equal(plainLetReference("LET(x,B2,x)", takes), "B2");
    assert.equal(plainLetReference("LET(x, Sheet2!B2:C3 ,y,x,y)", takes), "Sheet2!B2:C3");
    assert.equal(plainLetReference("LET(x,B2,x,C3,x)", takes), "C3");
    assert.equal(plainLetReference("LET(X,B2,x)", takes), "B2");
    assert.equal(plainLetReference("LET(x,B5,B2)", takes), "B2");
    assert.equal(plainLetReference("(LET(x,B2,x))", takes), "B2");
  });

  it("declines a reference with an end spelled as a bound name", () => {
    assert.equal(plainLetReference("LET(x,B2,x:x)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,y,x:x,y)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,y,Sheet2!$x:B9,y)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,X1:X13)", takes), null);
    assert.equal(plainLetReference("LET(b,B5,B1:B13)", takes), null);
    assert.equal(plainLetReference("LET(x,B2,B:B)", takes), "B:B");
    assert.equal(plainLetReference("LET(x,B2,X5)", takes), "X5");
    assert.equal(plainLetReference("LET(b,B5,B2:C3)", takes), "B2:C3");
  });

  it("declines a bound value or calculation that is no plain reference, a nested LET, a bad name or count", () => {
    [
      "LET(x,7,B2)",
      "LET(x,,B2)",
      "LET(x,(B2),x)",
      "LET(x,RAND(),B2)",
      "LET(x,INDEX(A1:B2,1,1),x)",
      "LET(x,B2,IF(TRUE,x))",
      "LET(x,B2,x+1)",
      "LET(x,B2,(x))",
      "LET(x,B2,LET(y,x,y))",
      "LET(x,y,B2)",
      "LET(B3,B2,B3)",
      "LET(x,B2)",
      "LET(x,B2,y,C3)",
      "IF(TRUE,B2)",
      "",
    ].forEach((text) => assert.equal(plainLetReference(text, takes), null, text));
    assert.equal(
      plainLetReference("LET(x,B2,x)", () => false),
      null,
    );
  });

  it("reads a plain reference as one with no call, operator or bracket", () => {
    assert.equal(isPlainReference("B2"), true);
    assert.equal(isPlainReference("'My Sheet'!A1:B3"), true);
    assert.equal(isPlainReference("'Q(1)'!A1"), true);
    ["(B2)", "B2+1", "B2,C3", "SUM(B2)", "x", "", "7", "ATAN2", "S!DAYS360", "XFE1", "A1:ATAN2"].forEach((text) =>
      assert.equal(isPlainReference(text), false, text),
    );
  });
});

describe("answersAgree", () => {
  it("agrees on one value, or a table of the same shape, cell by cell", () => {
    assert.equal(answersAgree(12, 12), true);
    assert.equal(answersAgree("t", "t"), true);
    assert.equal(answersAgree(BLANK_ELEMENT, BLANK_ELEMENT), true);
    assert.equal(answersAgree([[1, 2]], [[1, 2]]), true);
  });

  it("disagrees on another value, shape or kind, any error, and no answer", () => {
    assert.equal(answersAgree(12, 13), false);
    assert.equal(answersAgree(0, -0), false);
    assert.equal(answersAgree(0, ""), false);
    assert.equal(answersAgree([[12]], 12), false);
    assert.equal(answersAgree(12, [[12]]), false);
    assert.equal(answersAgree([[1, 2]], [[1], [2]]), false);
    assert.equal(answersAgree([[1, 2]], [[1, 3]]), false);
    assert.equal(answersAgree(NA_ERROR, NA_ERROR), false);
    assert.equal(answersAgree([[NA_ERROR]], [[NA_ERROR]]), false);
    assert.equal(answersAgree(Number.NaN, Number.NaN), false);
    assert.equal(answersAgree(null, 12), false);
    assert.equal(answersAgree(12, null), false);
  });
});

describe("answersAgreeErrorsIncluded", () => {
  it("agrees as answersAgree does, and on errors of one code, a number that is not finite read as #NUM!", () => {
    assert.equal(answersAgreeErrorsIncluded(12, 12), true);
    assert.equal(answersAgreeErrorsIncluded(NA_ERROR, NA_ERROR), true);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR, 1]], [[NA_ERROR, 1]]), true);
    assert.equal(answersAgreeErrorsIncluded(new SpreadsheetError("#N/A"), NA_ERROR), true);
    assert.equal(answersAgreeErrorsIncluded(Number.NaN, Number.POSITIVE_INFINITY), true);
    assert.equal(answersAgreeErrorsIncluded(NUM_ERROR, Number.NEGATIVE_INFINITY), true);
  });

  it("disagrees on another error, an error beside a value, another shape and no answer", () => {
    assert.equal(answersAgreeErrorsIncluded(NA_ERROR, DIV_ZERO_ERROR), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR]], [[DIV_ZERO_ERROR]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR, 1]], [[NA_ERROR, 2]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR], [1]], [[NA_ERROR]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR]], [[NA_ERROR], [1]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR, 1]], [[NA_ERROR]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR]], [[NA_ERROR, 1]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR], [1]], [[NA_ERROR], [2]]), false);
    assert.equal(answersAgreeErrorsIncluded(NA_ERROR, "#N/A"), false);
    assert.equal(answersAgreeErrorsIncluded("#N/A", NA_ERROR), false);
    assert.equal(answersAgreeErrorsIncluded(Number.NaN, DIV_ZERO_ERROR), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR]], NA_ERROR), false);
    assert.equal(answersAgreeErrorsIncluded(null, NA_ERROR), false);
  });
});

describe("the issue's formulas", () => {
  it("answer as their IF spelling", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(B2,1))", A1_B2],
      ["=SUM(A1:IFNA(B2,1))", A1_B2],
      ["=SUM(A1:LET(x,B2,x))", A1_B2],
      ["=SUM(A1:LET(x,B2,LET(y,x,y)))", A1_B2],
      ["=SUM(A1:LET(x,7,B2))", A1_B2],
      ["=COUNTBLANK(A11:LET(x,B12,x))", 4],
      ["=SUM(A1:IF(TRUE,B2))", A1_B2],
      ["=COUNTBLANK(A11:IF(TRUE,B12))", 4],
    ]);
  });

  it("read a blank cell IFERROR or IFNA passes as its reference, not as a time", () => {
    expectAnswers([
      ["=SUM(B2:IFNA(A11,Sheet2!A1))", B2_A11],
      ["=SUM(B2:IFERROR(A11,Sheet2!A1))", B2_A11],
      ["=COUNTBLANK(A11:IFERROR(B12,1))", 4],
    ]);
  });
});

describe("the permitted forms in the engine", () => {
  it("pass a first cell holding no error, on either side of `:`, grouped or inside another call", () => {
    expectAnswers([
      ["=SUM(IFERROR(B2,1):A1)", A1_B2],
      ["=SUM(A1:(IFERROR(B2,1)))", A1_B2],
      ["=SUM((A1):IFERROR(B2,1))", A1_B2],
      ["=SUM(A1:IFERROR($B$2,1))", A1_B2],
      ["=IF(TRUE,SUM(A1:IFNA(B2,1)))", A1_B2],
      ["=SUM(S!A1:IFERROR(S!B2,1))", A1_B2],
      ["=SUM(OFFSET(A1,0,0):IFERROR(B2,1))", A1_B2],
      ["=ROWS(A1:IFERROR(B2,1):C3)", 3],
      ["=LET(y,1,SUM(A1:IFERROR(B2,1)))", A1_B2],
      ["=ROWS(IFERROR(A11,1):IFNA(S!B2,1))", 10],
      ["=COUNTBLANK(IFERROR(A11,1):IFNA(S!B2,1))", 2],
      ["=ROWS(OFFSET (A1,0,0):IFERROR(B2,1))", 2],
      ["=ROWS(A1:IFERROR(B2,ATAN2(1,2):A1))", 2],
      ["=ROWS(A1:IFERROR(B2,LOG10(1):A1))", 2],
      ["=SUM(Sheet2!A1:IFNA(Sheet2!B2,1))", 5 + 6 + 7 + 8],
    ]);
  });

  it("pass the second reference when the first cell's error is caught, and the first when it is not, whatever it holds", () => {
    assert.deepEqual(
      engineValues(["ROWS(A1:IFERROR(F8,D5))", "ROWS(A1:IFNA(E8,D5))", "ROWS(A1:IFERROR(F8,B2:C3))", "ROWS(A1:IFERROR(F8,E8:F8))", "ROWS(A1:IFNA(F8,D5))"]),
      new Map<string, FormulaValue>([
        ["ROWS(A1:IFERROR(F8,D5))", 5],
        ["ROWS(A1:IFNA(E8,D5))", 5],
        ["ROWS(A1:IFERROR(F8,B2:C3))", 3],
        ["ROWS(A1:IFERROR(F8,E8:F8))", 8],
        ["ROWS(A1:IFNA(F8,D5))", 8],
      ]),
    );
  });

  it("pass LET's plain reference through names, at LET's registered argument count", () => {
    expectAnswers([
      ["=SUM(A1:LET(x,B2,y,x,y))", A1_B2],
      ["=SUM(A1:LET(x,B2:C3,x))", A1_C3],
      ["=SUM(Sheet2!A1:LET(x,Sheet2!B2,x))", 5 + 6 + 7 + 8],
      [`=SUM(A1:LET(${pairsOf(LET_MOST_PAIRS)},B2))`, A1_B2],
      [`=SUM(A1:LET(${pairsOf(LET_MOST_PAIRS + 1)},B2))`, "#ERROR!"],
    ]);
  });
});

describe("a drawn first argument in the engine", () => {
  it("passes the fallback it catches, on either side of `:`", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(RAND()/0,B2))", A1_B2],
      ["=SUM(A1:IFNA(NA()+RAND(),B2))", A1_B2],
      ["=SUM(IFERROR(RAND()/0,B2):A1)", A1_B2],
      ["=COUNTBLANK(A11:IFERROR(RAND()/0,B12))", 4],
    ]);
  });
});

describe("IFERROR and IFNA beside a bracketed range operand", () => {
  it("answer as their IF spelling where the brackets drop", () => {
    [
      ["=ROWS((A1):IFERROR(B2,Sheet2!A1))", "=ROWS((A1):IF(TRUE,B2,Sheet2!A1))", 2],
      ["=ROWS(IFNA(B2,Sheet2!A1):(A1))", "=ROWS(IF(TRUE,B2,Sheet2!A1):(A1))", 2],
      ["=ROWS((A1):IFERROR(S!B2,1))", "=ROWS((A1):IF(TRUE,S!B2,1))", 2],
      ["=SUM((B2):IFNA(A11,Sheet2!A1))", "=SUM((B2):IF(TRUE,A11,Sheet2!A1))", B2_A11],
      ["=SUM((A1):IFERROR(1/0,Sheet2!B2))", "=SUM((A1):IF(FALSE,1/0,Sheet2!B2))", "#VALUE!"],
    ].forEach(([formula, spelled, expected]) => {
      assert.deepEqual(answer(String(formula)), expected, String(formula));
      assert.deepEqual(answer(String(spelled)), expected, String(spelled));
    });
  });

  it("leave LET as on main", () => {
    expectAnswers([["=SUM((Sheet2!A1):LET(y,Sheet2!B2,y))", "#VALUE!"]]);
  });

  // Where the brackets stay, replacing the catcher by its cell would read a grouped operand as one cell.
  it("answer as on main where the brackets stay", () => {
    expectAnswers([
      ["=ROWS(A1:OFFSET(A1,ROWS((A1):IFERROR(B2,Sheet2!A1)),0))", "#VALUE!"],
      ["=ROWS((A1):IFNA(B2, Sheet2!A1))", "#VALUE!"],
      ["=ROWS((A1):IFERROR(B2,LET(y,Sheet2!A1,y)))", "#VALUE!"],
      ["=ROWS((A1):IFERROR(B2,IFNA(Sheet2!A1,1)))", "#VALUE!"],
      ["=ROWS((A1):IFERROR(B2,Sheet2!A1+RAND()))", "#VALUE!"],
      ["=ROWS(LAMBDA(x,A1)(1):IFNA(B2,0))", "#VALUE!"],
      ["=ROWS(LAMBDA(x,A1)(1):IFERROR(B2,0))", "#VALUE!"],
      ["=ROWS(IFERROR (B2,Sheet2!A1):(A1))", "#NAME?"],
      ["=ROWS(IFNA (B2,Sheet2!A1):D5:(A1))", "#NAME?"],
      ["=ROWS(A1:B5 (A1):IFERROR(B2,Sheet2!A1))", "#VALUE!"],
      ["=ROWS(A1:$B5 (A1):IFERROR(B2,Sheet2!A1))", "#VALUE!"],
      ["=ROWS(A1:B$5 (A1):IFNA(B2,Sheet2!A1))", "#VALUE!"],
      ["=SUM((Sheet2!A1):IFERROR(Sheet2!B2,0))", "#VALUE!"],
      ["=SUM((Sheet2!A1):(IFNA(Sheet2!B2,0)))", "#VALUE!"],
    ]);
  });
});

describe("forms outside the permitted ones", () => {
  // Each answer is origin/main's for the same formula.
  it("answer as on main", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(B2:B2,1))", "#VALUE!"],
      ["=SUM(A1:IFERROR((B2),1))", "#VALUE!"],
      ["=SUM(A1:IFERROR(B2,1,2))", "#ERROR!"],
      ["=SUM(A1:IFERROR(B2))", "#ERROR!"],
      ["=SUM(A1:IF(TRUE,IFERROR(B2,1)))", "#VALUE!"],
      ["=ROWS(A1:IF(TRUE,IFERROR(B2,1)))", "#VALUE!"],
      ["=ROWS(A1:CHOOSE(1,IFERROR(B2,1)))", "#VALUE!"],
      ["=COLUMNS(IF(TRUE,LET(x,C3,x)):A1)", "#VALUE!"],
      ["=SUM(A1:IFERROR(IF(TRUE,B2),1))", "#VALUE!"],
      ["=SUM(A1:LET(x,RAND(),B2))", "#VALUE!"],
      ["=COLUMNS(A1:LET(x,B2,x:x))", "#VALUE!"],
      ["=COLUMNS(A1:LET(x,B2,LET(y,x:x,y)))", "#VALUE!"],
      ["=SUM(A1:IFERROR(Sheet2!B2,1))", "#VALUE!"],
      ["=ROWS(A1:IFNA(Missing!B2,D5))", "#REF!"],
      ["=SUM(A1:IFERROR(B2,Missing!A1))", "#REF!"],
      ["=SUM(A1:LET(x,Missing!A1,y,B2,y))", "#REF!"],
      ["=ROWS(A1:IFERROR(1/0,OFFSET(C3,0,0)))", "#VALUE!"],
      ["=ROWS((A1):LET(x,Sheet2!A1,B2))", "#VALUE!"],
      ["=ROWS((A1):D5:LET(x,Sheet2!A1,B2))", "#VALUE!"],
      ["=ROWS(LET(x,Sheet2!A1,B2):D5:(A1))", "#VALUE!"],
      ["=ROWS(IFERROR(A11,1):LET(x,Sheet2!B2,x))", "#VALUE!"],
      ["=ROWS(A1:OFFSET(A1,ROWS((A1):LET(x,Sheet2!A1,B2)),0))", "#VALUE!"],
      ["=ROWS(A1:IFERROR(ATAN2,D5))", 1],
      ["=ROWS(A1:LET(x,ATAN2,B2))", "#VALUE!"],
      ["=ROWS(A1:IFERROR(XFE1,1))", "#VALUE!"],
      ["=ROWS(A1:$B$5 (A1):LET(x,Sheet2!A1,B2))", "#VALUE!"],
    ]);
  });

  it("read a plain LET naming a cell that holds an error as the range written there", () => {
    const values = engineValues(["SUM(A1:LET(x,F8,x))", "SUM(A1:F8)", "ROWS(A1:LET(x,F8,x))", "ROWS(A1:F8)"]);
    assert.deepEqual(values.get("SUM(A1:LET(x,F8,x))"), NA_ERROR);
    assert.deepEqual(values.get("SUM(A1:F8)"), NA_ERROR);
    assert.equal(values.get("ROWS(A1:LET(x,F8,x))"), 8);
    assert.equal(values.get("ROWS(A1:F8)"), 8);
  });

  it("answer as on main where an argument outside the permitted forms holds an error", () => {
    const texts = ["ROWS(A1:IFNA(IFNA(F8,D5),D5))", "ROWS(A1:IFERROR(1/0,(F8)))", "ROWS(A1:IFNA(INDEX(F1:F9,8),D5))"];
    engineValues(texts).forEach((value, text) => assert.deepEqual(value, DIV_ZERO_ERROR, text));
  });
});

describe("resolveChoiceRanges", () => {
  const twelve = (): number => 12;
  const contextWith = (evaluateTable: EvaluatorContext["evaluateTable"]): EvaluatorContext => ({
    getCellValue: twelve,
    getRangeValues: () => [12],
    evaluateFormula: twelve,
    evaluateValue: twelve,
    evaluateTable,
  });

  it("reads IFERROR's and IFNA's first argument with its shape kept, so a table passes nothing", () => {
    const table = contextWith(() => [[12]]);
    assert.equal(resolveChoiceRanges("ROWS(A1:IFERROR(B2,1))", table), "ROWS(A1:IFERROR(B2,1))");
    assert.equal(resolveChoiceRanges("ROWS(A1:IFNA(B2,1))", table), "ROWS(A1:IFNA(B2,1))");
    assert.equal(resolveChoiceRanges("ROWS(A1:IFERROR(B2,1))", contextWith(twelve)), "ROWS(A1:B2)");
  });
});

describe("holdsBracketedRangeOperand", () => {
  it("finds a bracketed operand beside a range operator, at any depth or place in the chain", () => {
    assert.equal(holdsBracketedRangeOperand("ROWS((A1):IFERROR(B2,1))"), true);
    assert.equal(holdsBracketedRangeOperand("ROWS(IFNA(B2,1):(A1))"), true);
    assert.equal(holdsBracketedRangeOperand("ROWS((A1:B2):LET(x,B2,x))"), true);
    assert.equal(holdsBracketedRangeOperand("ROWS((A1):D5:LET(x,B2,x))"), true);
    assert.equal(holdsBracketedRangeOperand("ROWS(A1:OFFSET(A1,ROWS((A1):B2),0))"), true);
    assert.equal(holdsBracketedRangeOperand("ROWS(B1 (A1):IFERROR(B2,1))"), true);
    assert.equal(holdsBracketedRangeOperand("ROWS(LOG10 (A1):IFERROR(B2,1))"), true);
    ["B5", "$B5", "B$5", "$B$5"].forEach((cell) => assert.equal(holdsBracketedRangeOperand(`ROWS(A1:${cell} (A1):IFERROR(B2,1))`), true, cell));
  });

  it("ignores a call's arguments, spaced or not, brackets away from a range operator, and a literal", () => {
    assert.equal(holdsBracketedRangeOperand("ROWS(OFFSET(A1,0,0):IFERROR(B2,1))"), false);
    assert.equal(holdsBracketedRangeOperand("ROWS(OFFSET (A1,0,0):IFERROR(B2,1))"), false);
    assert.equal(holdsBracketedRangeOperand("ROWS(IFERROR (B2,1):A1)"), false);
    assert.equal(holdsBracketedRangeOperand("ROWS(A1:IFERROR(B2,ATAN2(1,2):A1))"), false);
    assert.equal(holdsBracketedRangeOperand("ROWS(A1:IFERROR(B2,LOG10(1):A1))"), false);
    assert.equal(holdsBracketedRangeOperand("ROWS(A1:IFERROR(B2,DAYS360 (1,2):A1))"), false);
    assert.equal(holdsBracketedRangeOperand("ROWS((A1),IFERROR(B2,1))"), false);
    assert.equal(holdsBracketedRangeOperand('SUM((A1),IFERROR(B2,1),"(x):(y)")'), false);
    assert.equal(holdsBracketedRangeOperand(""), false);
  });
});

/** What `formula` answers with `b2` in B2 of the numbered grid. */
function answerWithB2(formula: string, b2: number): CellValue {
  const grid = GRID.map((row, at) => row.map((cell, col) => (at === 1 && col === 1 ? { v: b2 } : cell)));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...grid, [{ v: formula }]] }]);
  assert.ok(sheet, "the sheet is calculated");
  return cellAt(sheet.data, ROWS, 0);
}

describe("a first cell holding a number that is not finite", () => {
  it("is caught by IFERROR, as its handler catches it, and passed by IFNA and LET as the cell written", () =>
    [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].forEach((b2) => {
      assert.equal(answerWithB2("=ROWS(A1:IFERROR(B2,D5))", b2), 5, String(b2));
      // IFNA and a plain LET pass B2 as `ROWS(A1:B2)` written there reads it.
      assert.equal(answerWithB2("=ROWS(A1:IFNA(B2,D5))", b2), 2, String(b2));
      assert.equal(answerWithB2("=ROWS(A1:LET(x,B2,x))", b2), 2, String(b2));
    }));
});

// The forms are read on the formula as the engine reads it, after LET's names are written in, a unary plus is
// dropped and intersections are resolved; each of these answers as its IF spelling.
describe("a call the engine writes into a permitted form", () => {
  it("is followed", () => {
    expectAnswers([
      ["=LET(x,B2,SUM(A1:IFERROR(x,1)))", A1_B2],
      ["=LET(f,IFERROR,SUM(A1:f(B2,1)))", A1_B2],
      ["=ROWS(A1:IFNA(+B2,1))", 2],
      ["=SUM(A1:IFERROR(B1:B3 A2:C2,1))", A1_B2],
    ]);
  });
});

const baseSeed = Number(process.env["PASSED_REFERENCE_SEED"] ?? Date.now() % 1_000_000);
const TARGETS = ["B2", "C3", "E5", "A11", "B12", "F12"];
const DECOYS = ["B1", "F9", "7", "1/0", "NA()", "IF(TRUE,0,1)"];
const CAUGHT = ["F8"];
const READERS = ["SUM(A1:#)", "SUM(#:A1)", "COUNTBLANK(A1:#)", "ROWS(B3:#)", "COLUMNS(#:F1)"];
const SAMPLES = 120;

/** A permitted call that passes `target`, a decoy in the argument it does not pass. */
function wrapped(target: string, random: Random): string {
  const decoy = pick(random, DECOYS);
  return pick(random, [
    `IFERROR(${target},${decoy})`,
    `IFNA(${target},${decoy})`,
    `IFERROR(${pick(random, CAUGHT)},${target})`,
    `LET(x,${target},x)`,
    `LET(x,${pick(random, TARGETS)},y,${target},y)`,
  ]);
}

describe(`a reference passed by a generated permitted call beside the range operator (seed ${baseSeed})`, () => {
  it("answers as the cell written directly", () => {
    const random = seededRandom(baseSeed);
    const pairs = Array.from({ length: SAMPLES }, (): [string, string] => {
      const [target, reader] = [pick(random, TARGETS), pick(random, READERS)];
      return [reader.replace("#", wrapped(target, random)), reader.replace("#", target)];
    });
    const values = engineValues([...new Set(pairs.flat())]);
    pairs.forEach(([through, direct]) => assert.deepEqual(values.get(through), values.get(direct), `seed ${baseSeed}: ${through}`));
  });
});
