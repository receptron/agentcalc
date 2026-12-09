// Excel's unary minus keeps a value that tests as zero (0 <= x < 2^-1026) and negates every other one.
// Checked on the pure rules (unaryMinus, numberOperand, joinedArithmetic) in both directions, on Excel's
// recorded answers, and over generated formulas. Rerun with UNARY_MINUS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { unaryMinus } from "../../src/engine/unaryMinus.ts";
import { bracketedOperand, numberOperand } from "../../src/engine/numberOperand.ts";
import { joinedArithmetic } from "../../src/engine/joinedArithmetic.ts";
import { calculateSheet, errorCodeOf } from "../../src/engine/index.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { SIGNED_CELLS, signedExpression, signedFormulas } from "./signedArithmetic.ts";

const ZERO_TEST_BELOW = 2 ** -1026;
const ULP = Number.MIN_VALUE;
const TINY = Math.exp(-720);

describe("unaryMinus", () => {
  it("keeps a value from 0 up to below 2^-1026", () => {
    [0, ULP, TINY, ZERO_TEST_BELOW - ULP].forEach((value) => assert.ok(Object.is(unaryMinus(value), value), String(value)));
  });

  it("negates 2^-1026 and up, every negative value however small, and the infinities", () => {
    [ZERO_TEST_BELOW, 1, Number.MAX_VALUE, Infinity, -ULP, -TINY, -1, -Infinity].forEach((value) =>
      assert.ok(Object.is(unaryMinus(value), -value), String(value)),
    );
  });

  it("passes NaN through and keeps -0, which tests as zero", () => {
    assert.ok(Number.isNaN(unaryMinus(Number.NaN)));
    assert.ok(Object.is(unaryMinus(-0), -0));
  });
});

describe("numberOperand", () => {
  it("writes a negative value whose size tests as zero as a subtraction from 0", () => {
    assert.equal(numberOperand(-TINY), `(0-${String(TINY)})`);
    assert.equal(numberOperand(-ULP), "(0-5e-324)");
    assert.equal(numberOperand(-(ZERO_TEST_BELOW - ULP)), `(0-${String(ZERO_TEST_BELOW - ULP)})`);
  });

  it("writes every other number as JavaScript does", () => {
    [0, -0, TINY, 1, -1, -ZERO_TEST_BELOW, 1.5e300, -Number.MAX_VALUE, Infinity, -Infinity, Number.NaN].forEach((value) =>
      assert.equal(numberOperand(value), String(value), String(value)),
    );
  });

  it("bracketedOperand brackets numbers through numberOperand and logical values as written", () => {
    assert.equal(bracketedOperand(-TINY), `((0-${String(TINY)}))`);
    assert.equal(bracketedOperand(2), "(2)");
    assert.equal(bracketedOperand(true), "(true)");
  });
});

describe("joinedArithmetic", () => {
  it("writes an arithmetic operand as Excel's number for it", () => {
    assert.equal(joinedArithmetic(`-${String(TINY)}`), `(${String(TINY)})`);
    assert.equal(joinedArithmetic("0.1+0.2"), "(0.30000000000000004)");
    assert.equal(joinedArithmetic("-5"), "(-5)");
  });

  it("leaves text, logical words, errors and anything it cannot read as written", () => {
    ['"a"', "true", "1/0", "__text(1)", "", "1+"].forEach((operand) => assert.equal(joinedArithmetic(operand), operand, operand));
  });
});

describe("Excel's recorded answers (formulon subnormal_flush_ops, subnormal_flush; Mac en-US, Mac ja-JP, Win ja-JP)", () => {
  it("drops the sign below the threshold and keeps it at the threshold", () => {
    assert.equal(formulaValue("=-EXP(-720)*2^600"), 8.432773354194498e-133);
    assert.equal(formulaValue("=-(2^-1022*(1+2^-4)-2^-1022)*2^600"), -5.770611636116085e-129);
    assert.equal(formulaValue("=SQRT(ABS(-(-EXP(-720))))*1E200"), 4.50802706560016e43);
  });

  it("keeps a subtraction's sign, and a negative cell value's sign wherever it is written", () => {
    assert.equal(formulaValue("=SIGN(0-EXP(-720))"), -1);
    assert.equal(valueBelow([["=0-EXP(-720)"]], "=SIGN(A1+0)"), -1);
    assert.equal(valueBelow([["=0-EXP(-720)"]], '=A1&""'), "-0");
    assert.equal(valueBelow([["=0-EXP(-720)"]], "=SIGN(LET(x,A1,x+0))"), -1);
    assert.equal(valueBelow([["=EXP(-720)"]], '=-A1&""'), "0");
    assert.equal(valueBelow([["=0-EXP(-720)"]], "=SIGN(SUM(A1)+0)"), -1);
    assert.equal(valueBelow([["=0-EXP(-720)"], [1]], "=INDEX(SIGN(SORT(A1:A2)+0),1)"), -1);
    assert.equal(valueBelow([["=0-EXP(-720)"]], "=SIGN(LET(x,A1+0,(x)+0))"), -1);
    assert.equal(valueBelow([["=0-EXP(-720)"]], "=ISREF(LET(x,SUM(A1),IF(x+0<0,A1,1)))"), true);
  });
});

const baseSeed = Number(process.env["UNARY_MINUS_SEED"] ?? Date.now() % 1_000_000);
const EXPRESSIONS = 200;
const DEPTH = 2;

describe(`generated formulas with unary minus (seed ${baseSeed})`, () => {
  it("answer what Excel's rules answer", () => {
    const random = seededRandom(baseSeed);
    const formulas = Array.from({ length: EXPRESSIONS }, () => signedFormulas(signedExpression(random, DEPTH))).flat();
    const data = formulas.map(([formula], row) => [{ v: SIGNED_CELLS[row]?.formula ?? "" }, { v: formula }]);
    const calculated = calculateSheet({ name: "Sheet1", data }, undefined, { skipFormatting: true }).data;
    formulas.forEach(([formula, expected], row) => {
      const cell = calculated[row]?.[1];
      assert.equal(errorCodeOf(cell) ?? cell, expected, `seed ${baseSeed}: ${formula}`);
    });
  });
});
