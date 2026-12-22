// A range argument ending at a call that answers a value is #VALUE! whatever the call draws (#316).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { endsAtValueCall } from "../../src/engine/valueCallRangeEnd.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import "../../src/engine/functions/index.ts";
import { answer, expectAnswers } from "./passedReferenceSheet.ts";

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
const SEPARATOR = "|";

describe("endsAtValueCall", () => {
  it("finds a range with an operand that is a built-in call answering a value, on either side or spaced", () => {
    ["A1:RAND()", "RAND():A1", " A1 : RANDBETWEEN(1,2) ", "A1:SUM(SAMPLE(A1:A9,1))", "A1:B2:NOW()", "Sheet2!A1:TODAY()"].forEach((text) =>
      assert.equal(endsAtValueCall(text, isBuiltIn), true, text),
    );
  });

  it("finds none where every call may answer a reference, a call is a workbook's own, or the text is no whole range", () => {
    [
      "A1:B2",
      "A1:IF(RAND()>2,A2,A3)",
      "A1:INDEX(A1:A12,RANDBETWEEN(11,12))",
      "A1:OFFSET(A1,RAND(),0)",
      "A1:MYFUNC()",
      "SUM(A1:RAND())",
      "A1:RAND()+1",
      "(RAND()):A1",
      "RAND()",
      "",
      "A1:",
    ].forEach((text) =>
      assert.equal(
        endsAtValueCall(text, (name) => name !== "MYFUNC" && isBuiltIn(name)),
        false,
        text,
      ),
    );
  });
});

describe("a range argument ending at a call that draws", () => {
  it("answers #VALUE! in a range place, as a range ending at any other value does", () => {
    expectAnswers([
      ["=COUNTBLANK(A1:RAND())", "#VALUE!"],
      ["=COUNTBLANK(RAND():A1)", "#VALUE!"],
      ["=COUNTBLANK(A1:RANDBETWEEN(1,2))", "#VALUE!"],
      ["=COUNTBLANK(A1:NOW())", "#VALUE!"],
      ["=COUNTBLANK(A1:SUM(RAND()))", "#VALUE!"],
      ["=COUNTIF(A1:RAND(),1)", "#VALUE!"],
      ["=COUNTBLANK(A1:0.5)", "#VALUE!"],
    ]);
  });

  it("takes the draw once, as ROWS does, and leaves a range a call may end at a reference to be read", () => {
    const after = (formula: string): string => String(answer(`=IFERROR(${formula},0)&"${SEPARATOR}"&RAND()`)).split(SEPARATOR)[1] ?? "";
    assert.equal(after("COUNTBLANK(A1:RAND())"), after("ROWS(A1:RAND())"));
    assert.equal(typeof answer("=COUNTBLANK(A1:INDEX(A1:A12,RANDBETWEEN(11,12)))"), "number");
    assert.equal(typeof answer("=COUNTBLANK(A1:IF(RAND()>2,A2,A3))"), "number");
  });
});
