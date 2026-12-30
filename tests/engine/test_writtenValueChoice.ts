// answersWrittenValue: which texts answer only values written in them, so no reference need be looked for in them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answersWrittenValue, answersWrittenValueDrawingNothing, type BuiltIns } from "../../src/engine/writtenValueChoice.ts";
import { REGISTERED_BUILT_INS } from "../../src/engine/registeredBuiltIns.ts";
import "../../src/engine/index.ts";
import { choiceAnswerTexts } from "../../src/engine/writtenReferenceChoice.ts";
import { computedRangeError, readsRangeArguments } from "../../src/engine/rangeArguments.ts";

const BUILT_INS: BuiltIns = { ...REGISTERED_BUILT_INS, readsRanges: readsRangeArguments };

const VALUE_ANSWERING = [
  "1",
  " -2.5 ",
  "1E3",
  ".5",
  "TRUE",
  "false",
  '"a"',
  '""',
  "#N/A",
  "#DIV/0!",
  "(1)",
  "IF(LEN(SPARKLINE({1,2}))=0,1,2)",
  'IF(A1,"a",#N/A)',
  "IF(Missing!A1,1,2)",
  "CHOOSE(RAND()*2+1,1,2)",
  "IFS(A1,1,TRUE,2)",
  "SWITCH(A1,0,1,2)",
  "SWITCH(A1,0,1)",
  'IF(c,IF(d,TRUE,"b"),-2.5)',
  "(IF((c),(1),2))",
];

const REFUSED = [
  "",
  "A1",
  "S!A1",
  "A1:A2",
  "1+0",
  "-A1",
  "{1,2}",
  "SPARKLINE({1,2})",
  "IF(c,1)",
  "IF(c,1,)",
  "IF(c,1,A1)",
  "IF(c,A1,2)",
  "IF(c,1,{1,2})",
  "IF(c,1,2)+0",
  "IF(c,1,IF(d,1,A1))",
  "IF(c,1,LEN(A1))",
  "CHOOSE(1)",
  "CHOOSE(1,1,A1)",
  "IFS(c,1,d,A1)",
  "SWITCH(n,1,A1,2)",
  "SWITCH(n,1,1,A1)",
  "IFERROR(1,2)",
  "IFNA(1,2)",
  "LET(x,1,x)",
  "IF (c,1,2)",
  "(1,2)",
  "1 2",
  '"a',
  '"',
  '"a\\"',
  "'a'",
  "IFS(TRUE,1,A1)",
  "IFS(TRUE,1,FALSE)",
  "SWITCH(A1,1)",
  "CHOOSE(1)",
  "IF(c,1,2,3)",
];

describe("answersWrittenValue", () => {
  it("holds for a literal and for choices whose every answer is one, whatever decides them", () => {
    VALUE_ANSWERING.forEach((text) => assert.equal(answersWrittenValue(text), true, text));
  });

  it("fails for a reference, a calculation, an array, an empty answer, a malformed choice or any other call", () => {
    REFUSED.forEach((text) => assert.equal(answersWrittenValue(text), false, text));
  });
});

describe("answersWrittenValueDrawingNothing", () => {
  it("holds where every decider names only references, logical words and calls to built-ins that answer alike", () => {
    ["IF(LEN(SPARKLINE({1,2}))=0,1,2)", 'IF(A1=1,"a",#N/A)', "CHOOSE(MOD(A1,2)+1,1,2)", "IF(TRUE,1,2)", "1"].forEach((text) =>
      assert.equal(answersWrittenValueDrawingNothing(text, BUILT_INS), true, text),
    );
  });

  it("fails where a decider draws, hands a function on by name, binds a name, writes a range or calls what is not built in", () => {
    [
      "IF(RAND()<0.5,1,2)",
      "IF(REDUCE(A1,{100},RANDBETWEEN)<50,1,2)",
      "IF(SUM(MAP(A1,B1,RANDBETWEEN))<20,1,2)",
      "IF(MAP(A1,ABS)>0,1,2)",
      "IF(LET(f,RANDBETWEEN,f(1,2))=1,1,2)",
      "IF(LAMBDA(x,x)(1),1,2)",
      "IF(x,1,2)",
      "IF(MYFUNC(1),1,2)",
      "IF(c,1,A1)",
      "IF(A1:x,1,2)",
      "IF(SUM(A1:A2)>0,1,2)",
      "IF(#N/A/RANDBETWEEN,1,2)",
      "IF(A1#/RANDBETWEEN,1,2)",
      "IF(A1#/x,1,2)",
      "IF([x],1,2)",
      "IF($x,1,2)",
      "IF($A$1,1,2)",
      "IF(@A1,1,2)",
      "IF(1RANDBETWEEN,1,2)",
      "IF(.x,1,2)",
      "IF(1E+1x,1,2)",
      "IF(1LET(1,2,3),1,2)",
      "IF(ABS (1),1,2)",
      "IF({ABS(1)},1,2)",
      "IF(XMATCH(1,IF(A1,1,2)),1,2)",
      "IF(COUNTIF(A1,1),1,2)",
      "IF(ROWS(A1),1,2)",
    ].forEach((text) => assert.equal(answersWrittenValueDrawingNothing(text, BUILT_INS), false, text));
  });

  it("refuses a sheet's name however it is spelled, though it draws nothing, on purpose: only the names listed are permitted", () => {
    ["IF(S!A1>0,1,2)", "IF('S'!A1,1,2)", "IF(TRUE!A1,1,2)", "IF(A1!A1,1,2)"].forEach((text) =>
      assert.equal(answersWrittenValueDrawingNothing(text, BUILT_INS), false, text),
    );
    assert.equal(answersWrittenValueDrawingNothing("IF(A1,#DIV/0!,#REF!)", BUILT_INS), true);
  });

  it("refuses a choice called with more arguments than its built-in takes", () => {
    const ones = (count: number): string => Array.from({ length: count }, () => "1").join(",");
    assert.equal(answersWrittenValueDrawingNothing(`CHOOSE(${ones(255)})`, BUILT_INS), true);
    assert.equal(answersWrittenValueDrawingNothing(`CHOOSE(${ones(256)})`, BUILT_INS), false);
    assert.equal(answersWrittenValueDrawingNothing(`SWITCH(${ones(253)})`, BUILT_INS), true);
    assert.equal(answersWrittenValueDrawingNothing(`SWITCH(${ones(255)})`, BUILT_INS), false);
  });
});

/** `depth` IFs, each nested in the answer of the one around it. */
const nestedIfs = (depth: number): string => `${"IF(1,1,".repeat(depth)}2${")".repeat(depth)}`;
// The deepest nesting the rule takes; past it a text is turned away rather than scanned.
const DEEPEST_TAKEN = 64;
// Deep enough to exhaust the stack of a scan without a limit.
const PAST_THE_STACK = 4000;

describe("a choice nested past the limit", () => {
  it("is turned away at the first level past it", () => {
    assert.equal(answersWrittenValue(nestedIfs(DEEPEST_TAKEN)), true);
    assert.equal(answersWrittenValue(nestedIfs(DEEPEST_TAKEN + 1)), false);
  });

  it("is read as before at a range place, however deep, rather than overflowing the stack", () => {
    const reading = { sheetNames: [], referenceOf: () => null, decidedAhead: () => true, evaluate: () => 1 };
    assert.equal(computedRangeError(nestedIfs(PAST_THE_STACK), reading), undefined);
  });
});

describe("choiceAnswerTexts", () => {
  it("lists the answers of IF, CHOOSE, IFS and SWITCH, deciders left out, and null for any other text", () => {
    assert.deepEqual(choiceAnswerTexts("IF(c,1,2)"), ["1", "2"]);
    assert.deepEqual(choiceAnswerTexts("IF(c,1)"), [""]);
    assert.deepEqual(choiceAnswerTexts("CHOOSE(i,1,2,3)"), ["1", "2", "3"]);
    assert.deepEqual(choiceAnswerTexts("IFS(a,1,b,2)"), ["1", "2"]);
    assert.deepEqual(choiceAnswerTexts("SWITCH(n,0,1,2)"), ["1", "2"]);
    assert.deepEqual(choiceAnswerTexts("SWITCH(n,0,1,5,2)"), ["1", "2"]);
    ["IFERROR(1,2)", "SUM(1,2)", "IF (c,1,2)", "1", "", "IF(c,1,2)+0"].forEach((text) => assert.equal(choiceAnswerTexts(text), null, text));
  });
});
