// Arithmetic fails operator by operator, as Excel calculates it: the left operand's error first, a
// division by zero #DIV/0!, a result too large for a number #NUM!, a product or quotient below the
// smallest normal number 0. The generated check builds an
// expression tree, writes it as a formula, and compares the engine with the tree calculated directly.
// Rerun with ARITHMETIC_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { arithmeticError } from "../../src/engine/arithmeticOrder.ts";
import { power } from "../../src/engine/math-ops.ts";
import { POWER_CALL } from "../../src/engine/powerOperator.ts";
import { DIV_ZERO_ERROR, NUM_ERROR, SpreadsheetError, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("arithmeticError", () => {
  it("names the first operator that fails, left operand first", () => {
    assert.equal(arithmeticError("1*1e300*1e300"), NUM_ERROR);
    assert.equal(arithmeticError("1/0"), DIV_ZERO_ERROR);
    assert.equal(arithmeticError("0/0"), DIV_ZERO_ERROR);
    assert.equal(arithmeticError(`1/0+${POWER_CALL}((-1))(0.5)`), DIV_ZERO_ERROR);
    assert.equal(arithmeticError(`${POWER_CALL}((-1))(0.5)+1/0`), NUM_ERROR);
    assert.equal(arithmeticError("1/(1e300*1e300)"), NUM_ERROR);
    assert.equal(arithmeticError(`${POWER_CALL}(0)(-1)`), DIV_ZERO_ERROR);
    assert.equal(arithmeticError(" - ( 1e308 + 1e308 ) "), NUM_ERROR);
    assert.equal(arithmeticError("1e309+1/0"), NUM_ERROR);
  });

  it("is null for an expression that does not fail", () => {
    ["1+1", "-2", "--2", "1e308", "1e-320/1e10", `${POWER_CALL}(2)(${POWER_CALL}(3)(2))`, "(1)", "0.1+0.2", ".5*2"].forEach((expr) =>
      assert.equal(arithmeticError(expr), null, expr),
    );
  });

  it("is null for anything it does not read, so the caller keeps its own answer", () => {
    ["", "1+", "(1", "1)", "1==1/0", '"a"+1/0', "1/0 x", "a/0", "1/0,2", `${POWER_CALL}(1)`].forEach((expr) => assert.equal(arithmeticError(expr), null, expr));
  });
});

describe("a formula", () => {
  it("is #NUM! where the arithmetic overflows, where it was #DIV/0!", () => {
    ["=1E+300*1E+300", "=1E308+1E308", "=-1E308-1E308", "=1/(1E300*1E300)", "=1E308*10/0", "=(1E300*1E300)>1"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("answers the error met first, where a power's error won", () => {
    assert.equal(formulaValue("=1/0+(-1)^0.5"), "#DIV/0!");
    assert.equal(formulaValue("=(-1)^0.5+1/0"), "#NUM!");
    assert.equal(formulaValue("=1E309"), "#NUM!");
    assert.equal(formulaValue("=1E309+1/0"), "#NUM!");
    assert.equal(formulaValue("=1E300/(0^1E300)+1E200^1E200"), "#DIV/0!");
  });

  it("answers as before where nothing fails, or one thing does", () => {
    assert.equal(formulaValue("=1/0"), "#DIV/0!");
    assert.equal(formulaValue("=0/0"), "#DIV/0!");
    assert.equal(formulaValue("=10^400"), "#NUM!");
    assert.equal(formulaValue("=-2^2"), 4);
    assert.equal(formulaValue("=2^3^2"), 64);
    assert.equal(formulaValue("=0.1+0.2"), 0.1 + 0.2);
    assert.equal(formulaValue('=5="3"/0'), "#DIV/0!");
  });
});

type Tree = { number: string } | { negated: Tree } | { operator: string; left: Tree; right: Tree };
type Outcome = number | SpreadsheetError;

const NUMBERS = ["0", "1", "2", "-1", "0.5", "3", "10", "400", "1E200", "1E300", "1E308", "1E-300", "-2", "0.1", "1E-10", "1E-160", "2.5E-308"];
const SMALLEST_NORMAL = 2 ** -1022;
// Excel's unary minus returns a value its zero test reads as zero, 0 up to below 2^-1026, unchanged: formulon
// subnormal_flush_ops records =-EXP(-720)*2^600 as positive and =-(2^-1022*(1+2^-4)-2^-1022)*2^600 as negative.
const ZERO_TEST_BELOW = 2 ** -1026;
const OPERATORS = ["+", "-", "*", "/", "^"];
const DEPTH = 4;
const LEAF_CHANCE = 0.3;
const NEGATION_CHANCE = 0.15;
const GENERATED_FORMULAS = 400;

function tree(random: Random, depth: number): Tree {
  if (depth === 0 || random() < LEAF_CHANCE) return { number: pick(random, NUMBERS) };
  if (random() < NEGATION_CHANCE) return { negated: tree(random, depth - 1) };
  return { operator: pick(random, OPERATORS), left: tree(random, depth - 1), right: tree(random, depth - 1) };
}

/** The tree as formula text, every operation bracketed so precedence plays no part. */
function written(node: Tree): string {
  if ("number" in node) return node.number;
  if ("negated" in node) return `-(${written(node.negated)})`;
  return `(${written(node.left)}${node.operator}${written(node.right)})`;
}

function operated(operator: string, left: number, right: number): Outcome {
  if (operator === "^") return power(left, right);
  if (operator === "/" && right === 0) return DIV_ZERO_ERROR;
  const answers: Record<string, number> = { "+": left + right, "-": left - right, "*": left * right, "/": left / right };
  const unflushed = answers[operator] ?? Number.NaN;
  const result = (operator === "*" || operator === "/") && Math.abs(unflushed) < SMALLEST_NORMAL ? 0 : unflushed;
  return Number.isFinite(result) ? result : NUM_ERROR;
}

const excelNegated = (value: number): number => (value >= 0 && value < ZERO_TEST_BELOW ? value : -value);

/** The tree calculated directly: each operator in turn, the left operand's error first. */
function calculated(node: Tree): Outcome {
  if ("number" in node) return Number(node.number);
  if ("negated" in node) {
    const inner = calculated(node.negated);
    return isSpreadsheetErrorValue(inner) ? inner : excelNegated(inner);
  }
  const left = calculated(node.left);
  if (isSpreadsheetErrorValue(left)) return left;
  const right = calculated(node.right);
  return isSpreadsheetErrorValue(right) ? right : operated(node.operator, left, right);
}

/** Zero without its sign: a cell holds 0 where JavaScript may calculate -0. */
const unsignedZero = (value: unknown): unknown => (value === 0 ? 0 : value);

const baseSeed = Number(process.env.ARITHMETIC_SEED ?? Date.now() % 1_000_000);

describe(`a generated formula answers its tree calculated operator by operator (seed ${baseSeed})`, () => {
  it("for generated expressions over small, large and zero numbers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const node = tree(random, DEPTH);
      const expected = calculated(node);
      const formula = `=${written(node)}`;
      assert.equal(
        unsignedZero(formulaValue(formula)),
        unsignedZero(isSpreadsheetErrorValue(expected) ? expected.code : expected),
        `seed ${baseSeed}: ${formula}`,
      );
    });
  });
});
