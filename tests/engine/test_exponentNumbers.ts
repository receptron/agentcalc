// Numbers in E notation (#197): `1E3` written in a formula, and a cell whose number JS renders as
// `1e-7` or `1e+21`. The `E3` of `1E3` was read as a reference to E3, and the allowlists gating
// evaluation had no `e`, so a formula over a small or large number came back as its own text.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSafeArithmetic, isSafeComparison, withoutExponentMarkers } from "../../src/engine/translateFormula.ts";
import { findCellRefs, isSafeConcatExpression } from "../../src/engine/expressionText.ts";
import { extractCellReferences } from "../../src/engine/formulaRefs.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

const refsIn = (expr: string): string[] => findCellRefs(expr).map(({ ref }) => ref);

describe("withoutExponentMarkers", () => {
  it("takes out the marker between a digit and a digit", () => {
    assert.equal(withoutExponentMarkers("1E3"), "13");
    assert.equal(withoutExponentMarkers("2.5e-7*2"), "2.57*2");
    assert.equal(withoutExponentMarkers("1.e+21"), "1.21");
  });

  it("leaves an e that is not between a digit and a digit", () => {
    assert.equal(withoutExponentMarkers("e3"), "e3");
    assert.equal(withoutExponentMarkers("1e"), "1e");
    assert.equal(withoutExponentMarkers("1e+"), "1e+");
    assert.equal(withoutExponentMarkers("1ee3"), "1ee3");
    assert.equal(withoutExponentMarkers(""), "");
  });
});

describe("the evaluation allowlists accept E notation and nothing more", () => {
  it("accepts a number in E notation", () => {
    assert.equal(isSafeArithmetic("1e-7*2"), true);
    assert.equal(isSafeArithmetic("1e+21+1"), true);
    assert.equal(isSafeComparison("1E3>999"), true);
    assert.equal(isSafeConcatExpression('1e-7+""'), true);
  });

  it("still rejects any other letter", () => {
    ["e", "1e", "Math.E", "1e3.toString()", "constructor", "1x2"].forEach((expr) => {
      assert.equal(isSafeArithmetic(expr), false, expr);
      assert.equal(isSafeComparison(expr), false, expr);
    });
    assert.equal(isSafeConcatExpression("alert(1)"), false);
  });
});

describe("findCellRefs does not read a reference out of a number", () => {
  it("skips the exponent of a number", () => {
    assert.deepEqual(refsIn("1E3"), []);
    assert.deepEqual(refsIn("2.5E-3*2"), []);
    assert.deepEqual(refsIn(".5E2+1"), []);
  });

  it("still finds the references beside one", () => {
    assert.deepEqual(refsIn("1E3+A1"), ["A1"]);
    assert.deepEqual(refsIn("A10*1E2"), ["A10"]);
    assert.deepEqual(refsIn("Sheet1!E3+1E3"), ["Sheet1!E3"]);
    assert.deepEqual(refsIn("E3"), ["E3"]);
  });

  it("does not report the exponent as a cell the formula reads", () => {
    assert.deepEqual(extractCellReferences("=1E3"), []);
    assert.deepEqual(extractCellReferences("=1E3+E3"), [{ row: 2, col: 4 }]);
  });
});

describe("formulas over numbers in E notation", () => {
  it("reads a literal in E notation as its number", () => {
    assert.equal(formulaValue("=1E3"), 1000);
    assert.equal(formulaValue("=1e3"), 1000);
    assert.equal(formulaValue("=2.5E-3*2"), 0.005);
    assert.equal(formulaValue("=-1E-3"), -0.001);
    assert.equal(formulaValue("=1E+3>999"), true);
    assert.equal(formulaValue("=SUM(1E2,1)"), 101);
  });

  it("adds a literal to a cell instead of reading E3", () => {
    assert.equal(valueBelow([[3]], "=1E3+A1"), 1003);
    assert.equal(valueBelow([[3]], "=A1>1E2"), false);
  });

  it("does arithmetic over a cell JS writes in E notation", () => {
    assert.equal(valueBelow([[1e-7]], "=A1*2"), 2e-7);
    assert.equal(valueBelow([[1e-7]], "=A1+1"), 1.0000001);
    assert.equal(valueBelow([[1e21]], "=A1*2"), 2e21);
    assert.equal(valueBelow([[1e-7]], "=A1<0.001"), true);
  });

  it("does not let a word with an e through as a number", () => {
    assert.notEqual(formulaValue("=1e"), 1);
    assert.notEqual(formulaValue("=e3"), 3);
  });
});
