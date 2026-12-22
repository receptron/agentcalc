// shadowsCall: whether a LAMBDA parameter is spelled like a function called in an expression; and DERIV.TEXT's refusal
// of such a parameter, as INTEG.TEXT's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { shadowsCall } from "../../src/engine/functions/symbolic-call-shadow.ts";
import { ExprStore, type Expr } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";

function parsed(body: string, parameters: string[]): Expr {
  const node = parseBody(body, parameters, new ExprStore());
  assert.ok(node !== null, body);
  return node;
}

describe("shadowsCall", () => {
  it("finds a parameter spelled like a call anywhere in the nodes, in any case", () => {
    assert.equal(shadowsCall(["sin"], [parsed("SIN(sin)", ["sin"])]), true);
    assert.equal(shadowsCall(["Cos"], [parsed("x*EXP(cos(x)+1)", ["x"])]), true);
    assert.equal(shadowsCall(["x", "ln"], [parsed("x", ["x"]), parsed("2*LN(x)", ["x"])]), true);
  });

  it("is false where no call shares a parameter's spelling", () => {
    assert.equal(shadowsCall(["cos"], [parsed("cos^2+1", ["cos"])]), false);
    assert.equal(shadowsCall(["x"], [parsed("SIN(x)", ["x"])]), false);
    assert.equal(shadowsCall([], [parsed("SIN(1)", [])]), false);
    assert.equal(shadowsCall(["sin"], []), false);
  });
});

describe("DERIV.TEXT with a parameter spelled like a function", () => {
  it("is #N/A where the body or the only spelling of the derivative calls a parameter's name", () => {
    ["=DERIV.TEXT(LAMBDA(sign,ABS(sign)))", "=DERIV.TEXT(LAMBDA(sin,SIN(sin)))", "=DERIV.TEXT(LAMBDA(x,cos,SIN(x)*cos))"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#N/A", formula),
    );
  });

  it("writes TANH's derivative in the spelling no parameter captures", () => {
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(cosh,TANH(cosh)))"), "SECH(cosh)^2");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(sech,TANH(sech)))"), "1/COSH(sech)^2");
    assert.equal(formulaValue("=LAMBDA(cosh,SECH(cosh)^2)(1)"), formulaValue("=SECH(1)^2"));
  });

  it("answers as before where no call is captured, a parameter's name used only as a value included", () => {
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(cos,cos^2))"), "2*cos");
    assert.equal(formulaValue('=DERIV.TEXT(LAMBDA(x,ln,SQRT(x)+ln),"x")'), "1/(2*SQRT(x))");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x,TANH(x)))"), "SECH(x)^2");
  });
});

describe("DERIV.TEXT's spellings beside a captured one", () => {
  const nested = (depth: number): string => `${"TANH(".repeat(depth)}x${")".repeat(depth)}`;

  it("falls back to SECH past the formula length where COSH is captured, and is #N/A where both are", () => {
    const throughSech = String(formulaValue(`=DERIV.TEXT(LAMBDA(x,cosh,${nested(40)}))`));
    assert.ok(throughSech.includes("SECH") && !throughSech.includes("COSH"), throughSech.slice(0, 40));
    assert.ok(String(formulaValue(`=DERIV.TEXT(LAMBDA(x,y,${nested(40)}))`)).includes("COSH"));
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x,sech,cosh,TANH(x)))"), "#N/A");
    // SECH past the cell length, and the COSH text that fits is captured.
    assert.equal(formulaValue(`=DERIV.TEXT(LAMBDA(x,cosh,${nested(75)}))`), "#N/A");
  });

  it("stays #NUM! where no spelling fits, whatever a parameter is named, and checks only the final order", () => {
    [`=DERIV.TEXT(LAMBDA(x,y,${nested(110)}))`, `=DERIV.TEXT(LAMBDA(x,cosh,${nested(110)}))`].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula.slice(0, 30)),
    );
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x,sign,ABS(x)*sign),,2)"), "0");
  });
});
