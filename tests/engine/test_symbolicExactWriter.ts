// ExactWriter places a body's factor keeping its unary minus where the engine's minus may leave the value unchanged.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ExactWriter, negatesExactly } from "../../src/engine/functions/symbolic-exact-writer.ts";
import { ExprStore, type Expr } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { expressionText } from "../../src/engine/functions/symbolic-print.ts";
import { formulaValue } from "./formulaAnswers.ts";

const TINY_POSITIVE = 1e-310;
const SMALLEST_SUBNORMAL = 5e-324;
const BELOW_ZERO_TEST = 2 ** -1026;

function parsedIn(store: ExprStore, body: string): Expr {
  const node = parseBody(body, ["x", "y"], store);
  assert.ok(node !== null, body);
  return node;
}

function placed(factor: string, expr: string, side: "left" | "right" | "divisor"): string {
  const store = new ExprStore();
  const writer = new ExactWriter(store);
  const [factorNode, exprNode] = [parsedIn(store, factor), parsedIn(store, expr)];
  if (side === "divisor") return expressionText(writer.divideByFactor(exprNode, factorNode));
  return expressionText(writer.multiplyFactor(factorNode, exprNode, side));
}

const negates = (body: string): boolean => negatesExactly(parsedIn(new ExprStore(), body));

describe("negatesExactly", () => {
  it("holds for a number outside the engine's zero test and for products, quotients and loop powers, which hold no subnormal", () => {
    [2, 0.5, 1e-300, BELOW_ZERO_TEST, 0].forEach((value) => assert.ok(negatesExactly(new ExprStore().number(value)), String(value)));
    ["x*y", "x/y", "x^2", "y*(1/y)", "-2", "-(x*y)", "--3"].forEach((body) => assert.ok(negates(body), body));
  });

  it("fails for a value the engine's minus can leave unchanged: a tiny number, a parameter, a sum or a call", () => {
    [TINY_POSITIVE, SMALLEST_SUBNORMAL].forEach((value) => assert.equal(negatesExactly(new ExprStore().number(value)), false, String(value)));
    ["y", "x+y", "x-y", "EXP(x)", "-y", "--y", "ABS(y)"].forEach((body) => assert.equal(negates(body), false, body));
  });

  it("fails for a power the engine takes outside its multiply loop, which can keep a subnormal", () => {
    ["x^0.5", "x^y", "x^4294967295", "x^(1+1)", "-(x^0.5)"].forEach((body) => assert.equal(negates(body), false, body));
  });
});

describe("ExactWriter's placing of a body's factor", () => {
  it("moves a minus out off a number or a product, as multiply always does", () => {
    assert.equal(placed("-2", "x", "left"), "-(2*x)");
    assert.equal(placed("-(y*x)", "x", "right"), "-(x*(y*x))");
    assert.equal(placed("-(x^2)", "y", "divisor"), "-(y/x^2)");
    assert.equal(placed("-(-2)", "EXP(x)", "left"), "2*EXP(x)");
  });

  it("keeps a minus on a parameter, a sum or a call where the body has it", () => {
    assert.equal(placed("-y", "x", "left"), "-y*x");
    assert.equal(placed("-y", "x", "right"), "x*-y");
    assert.equal(placed("-(x+y)", "x", "divisor"), "x/-(x + y)");
    assert.equal(placed("-EXP(y)", "x", "left"), "-EXP(y)*x");
  });

  it("still moves out a minus the rule wrote on the other side, and takes ×0 and ×1", () => {
    assert.equal(placed("-y", "-COS(x)", "left"), "-(-y*COS(x))");
    assert.equal(placed("-y", "-COS(x)", "divisor"), "-(COS(x)/-y)");
    assert.equal(placed("-y", "-1", "left"), "-y*-1");
    assert.equal(placed("-y", "0", "left"), "0");
    assert.equal(placed("-y", "1", "right"), "-y");
  });
});

describe("INTEG.TEXT with a minus on a tiny parameter", () => {
  const definite = (body: string, y: number, [a, b]: readonly [string, string] = ["1E10", "2E10"]): unknown => {
    const text = String(formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${body}))`));
    return formulaValue(`=LAMBDA(x, y, ${text})(${b}, ${y}) - LAMBDA(x, y, ${text})(${a}, ${y})`);
  };
  // The engine's minus leaves y = 1E-310 positive, so these bodies are positive. They reach y through each place a
  // body's factor is written: either side of a product, the factors applied to a product with x on both sides, a
  // numerator, a divisor and a term free of x; 0.5^1029.5 is a power the engine leaves subnormal.
  it("keeps the body's sign", () => {
    ["(-y)*x", "x*(-y)", "(x*(-y))*(x*x)", "(x*x)*((-y)*x)", "-y/(x/10000000000000)", "-y", "-(0.5^1029.5)*x"].forEach((body) => {
      const value = definite(body, TINY_POSITIVE);
      assert.ok(typeof value === "number" && value > 0, `${body}: ${String(value)}`);
    });
    const divided = definite("x/-y", TINY_POSITIVE, ["0.001", "0.002"]);
    assert.ok(typeof divided === "number" && divided > 0, String(divided));
    const both = definite("(-y)*(-x)", TINY_POSITIVE);
    assert.ok(typeof both === "number" && both < 0, String(both));
  });

  it("is unchanged at an ordinary value", () => {
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, (-y)*x))"), "-y*(1/2*x^2)");
    assert.equal(definite("(-y)*x", 3), -4.5e20);
  });
});
