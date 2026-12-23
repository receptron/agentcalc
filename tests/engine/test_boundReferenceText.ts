// A reference naming a sheet, bound to a name, stays one operand beside the range operator (#278).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { boundTextInPlace, standsBesideRangeOperator } from "../../src/engine/boundReferenceText.ts";

describe("standsBesideRangeOperator", () => {
  it("finds the operator before or after, past spaces", () => {
    [
      ["x:B2", 0, ":B2"],
      ["B2:x", 3, ""],
      ["B2 : x", 5, ""],
      ["x  :B2", 0, "  :B2"],
    ].forEach(([text, start, after]) => assert.equal(standsBesideRangeOperator(String(text), Number(start), String(after)), true, String(text)));
  });

  it("finds none beside another operator, a comma, a bracket, or at either end", () => {
    [
      ["x+B2", 0, "+B2"],
      ["SUM(x,B2)", 4, ",B2)"],
      ["(x)", 1, ")"],
      ["x", 0, ""],
      ["", 0, ""],
      ["A1:(x)", 4, ")"],
    ].forEach(([text, start, after]) => assert.equal(standsBesideRangeOperator(String(text), Number(start), String(after)), false, String(text)));
  });
});

describe("boundTextInPlace", () => {
  it("brackets a reference naming a sheet beside the range operator", () => {
    ["Sheet2!A1", "'My Sheet'!A1", "Sheet2!A1:B2", "Sheet2!$A$1", "Sheet2!A:A"].forEach((bound) =>
      assert.equal(boundTextInPlace(bound, true), `(${bound})`, bound),
    );
  });

  it("leaves any other text, and every text away from the operator, as bound", () => {
    ["A1", "B2:C3", "(A1,B1)", "5", '"a!b"', "LET.VALUE(1)", "", "Sheet2!A1+1"].forEach((bound) => assert.equal(boundTextInPlace(bound, true), bound, bound));
    ["Sheet2!A1", "A1"].forEach((bound) => assert.equal(boundTextInPlace(bound, false), bound, bound));
  });
});
