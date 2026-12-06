// Negating zero (#644): `=-A1` with A1 blank answered JavaScript's -0, which `Intl.NumberFormat` writes `-0`.
// Excel has no negative zero; its zero test and number formats read -0 as 0.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withoutNegativeZero } from "../../src/engine/negativeZero.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

const isPlainZero = (value: unknown): boolean => Object.is(value, 0);

describe("withoutNegativeZero", () => {
  it("reads -0 as 0", () => {
    assert.ok(isPlainZero(withoutNegativeZero(-0)));
    assert.ok(isPlainZero(withoutNegativeZero(0)));
  });

  it("keeps every other number, however small, and NaN and the infinities", () => {
    assert.equal(withoutNegativeZero(-5e-324), -5e-324);
    assert.equal(withoutNegativeZero(5e-324), 5e-324);
    assert.equal(withoutNegativeZero(-1), -1);
    assert.equal(withoutNegativeZero(-Infinity), -Infinity);
    assert.ok(Number.isNaN(withoutNegativeZero(Number.NaN)));
  });
});

describe("arithmetic that comes to zero answers 0", () => {
  it("negating a blank, zero or a zero sum", () => {
    ["=-0", "=-(0)", "=-(1-1)", "=-SUM(0)", "=2*-0", "=0*-1", "=-0%", "=IF(TRUE,-0)", "=MIN(-0)"].forEach((formula) =>
      assert.ok(isPlainZero(formulaValue(formula)), formula),
    );
    assert.ok(isPlainZero(valueBelow([[""]], "=-A1")));
    assert.ok(isPlainZero(valueBelow([[0]], "=-A1*1")));
  });

  it("keeps negative answers, errors and text", () => {
    assert.equal(formulaValue("=-2"), -2);
    assert.equal(formulaValue("=-2^2"), 4);
    assert.equal(formulaValue("=1/-0"), "#DIV/0!");
    assert.equal(formulaValue('=-0&""'), "0");
  });
});
