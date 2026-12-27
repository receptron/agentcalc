// Which texts answer a value, never a reference, by their grammar alone (valueGrammar.ts): a value-answering operator
// outside every bracket, or one whole call to a public built-in function answering no reference.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answersValueByGrammar } from "../../src/engine/valueGrammar.ts";
import { internalLiterals } from "../../src/engine/stringLiterals.ts";

const BUILT_IN = new Set(["SUM", "SQRT", "NA", "IF", "INDEX", "OFFSET", "XLOOKUP", "LET", "LAMBDA", "CHOOSE", "IFERROR", "SINGLE", "TAKE", "DROP"]);
const isBuiltIn = (name: string): boolean => BUILT_IN.has(name.toUpperCase());
const answersValue = (text: string): boolean => answersValueByGrammar(text, isBuiltIn);

// Texts that may answer a reference or are no value-answering form.
const REFUSED = [
  "A2",
  "(A2)",
  "+A2",
  "++A2",
  "+ +A2",
  "@+A2",
  "(+A2)",
  "A1:A3",
  "A2#",
  "A1:A2 A2",
  "Sheet2!A1",
  "Name",
  "IF(TRUE,A2)",
  "if(TRUE,A2)",
  "INDEX(A1:A3,1)",
  "OFFSET(A1,1,0)",
  "XLOOKUP(1,A1:A3,A1:A3)",
  "CHOOSE(1,A2)",
  "IFERROR(A2,1)",
  "LET(x,A2,x)",
  "LAMBDA(x,x)(A2)",
  "SINGLE(A2)",
  "TAKE(A1:A3,2)",
  "DROP(A1:A3,1)",
  "UNKNOWNFN(1)",
  "LET.VALUE(1)",
  "SUM (A1)",
  "SUM(A1)(1)",
  "SUM(A1),SUM(A2)",
  "IF(TRUE,A1/0,A2)",
  "{1,2}",
  '"1/0"',
  "#DIV/0!",
  "#N/A",
  "",
];

describe("answersValueByGrammar", () => {
  it("permits a value-answering operator outside every bracket", () => {
    [
      "1/0",
      "A2/0",
      "B2*2",
      "A1-1",
      "-A2",
      "2^3",
      'A1&"x"',
      "A1=1",
      "A1<>1",
      "A1>=1",
      "A2%",
      "A1+1",
      "A1 + +1",
      "(A1)+1",
      "A2%+1",
      "-+A2",
      "(A2)+0",
      " (1/0) ",
      "((1/0))",
      "IF(TRUE,A2)*1",
      "A1:A2/0",
      "LET.VALUE(1)/0",
      "1E-5*A1",
    ].forEach((text) => assert.equal(answersValue(text), true, text));
  });

  it("permits one whole call to a public built-in answering no reference", () => {
    ["SUM(A1:A3)", "SQRT(-1)", "NA()", "sqrt(A1)", "(SUM(A1))", 'SUM(")")'].forEach((text) => assert.equal(answersValue(text), true, text));
  });

  // The evaluator's text escapes a doubled quote, so a literal's brackets and operators must stay unread.
  it("reads no bracket or operator inside a text literal holding a quote", () => {
    assert.equal(answersValue(internalLiterals('IF(TRUE,A2,"a""b)+")')), false);
    assert.equal(answersValue(internalLiterals('"a""b"+1')), true);
    assert.equal(answersValue(internalLiterals('SUM("a""b)")')), true);
  });

  it("refuses a reference, a name, a reference-answering or unknown call, and operators only inside brackets", () => {
    REFUSED.forEach((text) => assert.equal(answersValue(text), false, text));
  });
});
