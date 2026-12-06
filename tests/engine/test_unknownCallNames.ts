// A name with digits written before "(" that is no function is a call of what it names. A cell on Excel's grid
// (`A1(2)`, `SHA256(A1)`) is a reference, and calling a reference is #REF!, as Excel's recorded `=A1(1)` answers.
// Past the grid (`XYZ1`, `ABCD1`) the word is a name, and an unknown one is #NAME?. Either used to be read as a
// cell's value, giving #ERROR! or the formula's broken text ("0(1,2)").
// The generated check: such a call anywhere outside a string literal makes the formula that error, and the same
// formula with the call replaced by a registered one does not. Rerun with UNKNOWN_CALL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [[3], [4]];

describe("a name with digits before a bracket", () => {
  it("is #REF! for a cell on the grid, alone, inside a call and inside arithmetic", () => {
    ["=SHA256(A1)", "=FOO1(1)", "=ABC123(1,2)", "=FOO1(A1)+1", "=SUM(X2(1),2)", '=A1(2)&"!"', "=FOO1(A1:A2)>0"].forEach((formula) =>
      assert.equal(valueBelow(ROWS, formula), "#REF!", formula),
    );
  });

  it("is #NAME? for a word past the grid, which is a name no function has", () => {
    ["=XYZ1(1)", "=ABCD1(2)", "=ZZZ9(A1)+1", "=SUM(XFE1(1),2)"].forEach((formula) => assert.equal(valueBelow(ROWS, formula), "#NAME?", formula));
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
const ON_GRID = ["A1", "B2", "FOO1", "AB12", "SHA256", "X2", "LOG1", "Q9"];
const PAST_GRID = ["XYZ1", "ABCD1", "ZZZ9", "XFE1"];
const KNOWN = ["ABS", "LOG10", "SIGN", "INT"];
const WRAPPERS = ["#", "#+1", "SUM(#,2)", '#&"!"', "MAX(1,#)*A1", "IF(TRUE,#,0)", "ROUND(#,0)"];

describe(`a call of a name with digits poisons the formula, a known one does not (seed ${baseSeed})`, () => {
  it("over generated formulas", () => {
    const random = seededRandom(baseSeed);
    const pick = (list: string[]): string => list[Math.floor(random() * list.length)] ?? "";
    Array.from({ length: 200 }).forEach(() => {
      const wrapper = pick(WRAPPERS);
      const argument = pick(["1", "A1", "-2", "A2"]);
      const written = (name: string): string => `=${wrapper.replace("#", `${name}(${argument})`)}`;
      const [cell, word, known] = [written(pick(ON_GRID)), written(pick(PAST_GRID)), written(pick(KNOWN))];
      assert.equal(valueBelow(ROWS, cell), "#REF!", `seed ${baseSeed}: ${cell}`);
      assert.equal(valueBelow(ROWS, word), "#NAME?", `seed ${baseSeed}: ${word}`);
      assert.ok(!["#NAME?", "#REF!"].includes(String(valueBelow(ROWS, known))), `seed ${baseSeed}: ${known}`);
    });
  });
});
