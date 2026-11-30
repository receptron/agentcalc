// A name with digits written before "(" that is no function (`SHA256(A1)`, `FOO1(2)`) is #NAME?, as Excel
// answers. It used to be read as a cell reference, giving #ERROR! or the formula's broken text ("0(1,2)").
// The generated check: such a call anywhere outside a string literal makes the formula #NAME?, and the same
// formula with the call replaced by a registered one does not. Rerun with UNKNOWN_CALL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [[3], [4]];

describe("an unknown name with digits before a bracket", () => {
  it("is #NAME?, alone, inside a call and inside arithmetic", () => {
    ["=SHA256(A1)", "=FOO1(1)", "=ABC123(1,2)", "=FOO1(A1)+1", "=SUM(X2(1),2)", '=A1(2)&"!"', "=FOO1(A1:A2)>0"].forEach((formula) =>
      assert.equal(valueBelow(ROWS, formula), "#NAME?", formula),
    );
  });

  it("stays text inside a string literal", () => {
    assert.equal(valueBelow(ROWS, '="x"&"FOO1(2)"'), "xFOO1(2)");
    assert.equal(valueBelow(ROWS, '=LEN("SHA256(A1)")'), 10);
  });

  it("leaves registered names with digits, and a cell reference not before a bracket, as they were", () => {
    assert.equal(valueBelow(ROWS, "=LOG10(100)+A1"), 5);
    assert.equal(valueBelow(ROWS, "=ATAN2(1,0)"), 0);
    assert.equal(valueBelow(ROWS, "=log10(1000)"), 3);
    assert.equal(valueBelow(ROWS, "=A1*(2)"), 6);
    assert.equal(valueBelow(ROWS, "=(A1)+(A2)"), 7);
  });
});

const baseSeed = Number(process.env.UNKNOWN_CALL_SEED ?? Date.now() % 1_000_000);
const UNKNOWN = ["A1", "B2", "FOO1", "AB12", "SHA256", "X2", "LOG1", "Q9"];
const KNOWN = ["ABS", "LOG10", "SIGN", "INT"];
const WRAPPERS = ["#", "#+1", "SUM(#,2)", '#&"!"', "MAX(1,#)*A1", "IF(TRUE,#,0)", "ROUND(#,0)"];

describe(`an unknown call poisons the formula, a known one does not (seed ${baseSeed})`, () => {
  it("over generated formulas", () => {
    const random = seededRandom(baseSeed);
    const pick = (list: string[]): string => list[Math.floor(random() * list.length)] ?? "";
    Array.from({ length: 200 }).forEach(() => {
      const wrapper = pick(WRAPPERS);
      const argument = pick(["1", "A1", "-2", "A2"]);
      const unknown = `=${wrapper.replace("#", `${pick(UNKNOWN)}(${argument})`)}`;
      const known = `=${wrapper.replace("#", `${pick(KNOWN)}(${argument})`)}`;
      assert.equal(valueBelow(ROWS, unknown), "#NAME?", `seed ${baseSeed}: ${unknown}`);
      assert.notEqual(valueBelow(ROWS, known), "#NAME?", `seed ${baseSeed}: ${known}`);
    });
  });
});
