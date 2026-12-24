// Which failed reference calls answer the same error as a value: one INDEX, OFFSET or INDIRECT call over single
// values only, so it lifts over none of them (#279).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { failsAlikeAsValue, isSurelyOneValue } from "../../src/engine/scalarReferenceCall.ts";

/** A stand-in for the registry's table test: an array constant or a SEQUENCE call answers a table. */
const answersTable = (text: string): boolean => text.startsWith("{") || /^SEQUENCE\(/i.test(text);
/** A stand-in for the union test: a cell, a range, or pieces of them in brackets. */
const isWrittenReference = (text: string): boolean => /^\(?[\w$!:]+(?:,[\w$!:]+)*\)?$/.test(text) && !/^\d+$/.test(text);
const tests = { answersTable, isWrittenReference };

describe("isSurelyOneValue", () => {
  it("accepts numbers, one cell, logical values, text and calls over them", () => {
    ["9", "-1.5", "A1", "$B$2", "TRUE", '"x"', "IF(RAND()>0.2,9,1)", "SUM(A1,2)", "1E5", '"A1:A3"'].forEach((arg) =>
      assert.ok(isSurelyOneValue(arg, answersTable), arg),
    );
  });
  it("refuses ranges, sheets, spills, unions, names, tables and error codes", () => {
    ["A1:A3", "-A1:A3", "S!A1", "A1#", "(A1,A2)", "x", "myRange", "{1,2}", "SEQUENCE(2)", "#N/A", "LET(x,9,x)", "IF(TRUE,A1:A3)"].forEach((arg) =>
      assert.ok(!isSurelyOneValue(arg, answersTable), arg),
    );
  });
});

describe("failsAlikeAsValue", () => {
  it("accepts one INDEX, OFFSET or INDIRECT call whose value arguments are single values", () => {
    ["INDEX(A1:A4,9)", "INDEX((A1,A2),1,1,3)", "OFFSET(A1,-9,0)", "OFFSET(A1:A2,1,,)", 'INDIRECT("zz")', " index(A1:A4,IF(RAND()>0.2,9,1)) "].forEach((call) =>
      assert.ok(failsAlikeAsValue(call, tests), call),
    );
  });
  it("refuses a call that may lift, a LET, a choice, another call and more after the call", () => {
    [
      "INDEX(A1:A4,A1:A3)",
      "INDEX((A1,A2),{1,2},1,3)",
      "OFFSET(A1,{1;-9},0)",
      'INDIRECT({"zz","A1"})',
      "INDIRECT(A1:A2)",
      "LET(x,9,INDEX(A1:A4,x))",
      "IF(TRUE,INDEX(A1:A4,9))",
      "SUM(A1)",
      "INDEX(A1:A4,9)+1",
      "",
      "#REF!",
    ].forEach((call) => assert.ok(!failsAlikeAsValue(call, tests), call));
  });
});
