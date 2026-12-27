/**
 * TAYLOR of ASIN, ACOS, ASINH and ACOSH whose coefficient is below the normal doubles, read by a later large factor (#737):
 * a consumer that lifts it keeps its plain answer only within the function's scaled bound, and answers #NUM! otherwise.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionView } from "../../src/engine/functions/taylor-function-bounds.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";

const NUM = ["#NUM!"];

const answerOf = (body: string, order: number): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]);

describe("TAYLOR of ASIN, ACOS, ASINH and ACOSH, bounded as the integral of ±a′/√(±1 ± a²) (#737)", () => {
  it("refuses a lifted lost coefficient at 0, away from it, near an endpoint and where a² passes the doubles", () =>
    [
      ["1E300*ASIN(1E-120*x)", 3],
      ["1E300*ACOS(1E-120*x)", 3],
      ["1E300*ASINH(1E-120*x)", 3],
      ["1E300*ASIN(0.5+1E-200*x)", 2],
      ["1E300*ACOS(0.5+1E-200*x)", 2],
      ["1E300*ASINH(0.5+1E-200*x)", 2],
      ["1E300*ACOSH(2+1E-200*x)", 2],
      ["1E300*ASINH(1E20+1E-300*x)", 1],
      ["1E300*ACOSH(1E20+1E-300*x)", 1],
      ["1E300*ASIN(1-2^-53+1E-200*x)", 2],
      ["1E300*ACOSH(1+2^-52+1E-200*x)", 2],
      ["1E300*ASINH(1E200+1E-200*x)", 1],
    ].forEach(([body, order]) => assert.deepEqual(answerOf(String(body), Number(order)), NUM, String(body))));

  it("keeps the unlifted call, structural zeros, a cancellation of equal calls and subnormals the bound holds", () => {
    assert.deepEqual(answerOf("ASIN(0.5+1E-200*x)", 2), [0.5235987755982989, 1.1547005383792515e-200, 0]);
    assert.deepEqual(answerOf("ACOSH(2+1E-200*x)", 2), [1.3169578969248166, 5.7735026918962574e-201, 0]);
    assert.deepEqual(answerOf("1E300*ASIN(1E-200*x^2)", 4), [0, 0, 1e100, 0, 0]);
    assert.deepEqual(answerOf("1E300*ACOS(1E-200*x^2)", 4), [1.5707963267948966e300, 0, -1e100, 0, 0]);
    assert.deepEqual(answerOf("1E300*ASINH(1E-200*x^2)", 4), [0, 0, 1e100, 0, 0]);
    assert.deepEqual(answerOf("1E300*ACOSH(2+1E-200*x^2)", 3), [1.3169578969248166e300, 0, 5.773502691896257e99, 0]);
    assert.deepEqual(answerOf("1E300*ASIN(1E-310*x)", 1), [0, 9.999999999999969e-11]);
    assert.deepEqual(answerOf("1E300*ACOS(1E-310*x)", 1), [1.5707963267948966e300, -9.999999999999969e-11]);
    assert.deepEqual(answerOf("1E300*ASINH(1E-310*x)", 1), [0, 9.999999999999969e-11]);
    assert.deepEqual(answerOf("1E300*ACOSH(2+1E-310*x)", 1), [1.3169578969248166e300, 5.7735026918961294e-11]);
    assert.deepEqual(answerOf("1E300*(ASIN(0.5+x)-ASIN(0.5+x))", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("1*ASIN(0.5+1.6E-160*x)", 2), [0.5235987755982989, 1.8475208614068025e-160, 9.85e-321]);
    assert.deepEqual(answerOf("1*ASINH(0.5+1.6E-160*x)", 3), [0.48121182505960347, 1.4310835055998655e-160, -4.58e-321, 0]);
    assert.deepEqual(answerOf("1*ACOSH(2+1.6E-160*x)", 2), [1.3169578969248166, 9.237604307034013e-161, -4.926e-321]);
    assert.deepEqual(answerOf("1*ASINH(0.5+1E-104*x)", 3), [0.48121182505960347, 8.944271909999158e-105, -1.7888543819998313e-209, -4.770278352e-314]);
  });

  it("keeps the refusals at an endpoint and outside the domain", () =>
    ["ASIN(1+x)", "ACOS(-1+x)", "ACOSH(1+x)", "ACOSH(1E200+x)"].forEach((body) => assert.deepEqual(answerOf(body, 1), NUM, body)));
});

describe("functionView of ASIN, ACOS, ASINH and ACOSH", () => {
  it("takes one argument only, and is null at an endpoint or outside the domain", () => {
    assert.ok(functionView("ASIN", [[0.5, 1e-200, 0]], [Math.asin(0.5), 1.1547005383792515e-200, 0]) !== null);
    assert.equal(
      functionView(
        "ASIN",
        [
          [0.5, 1e-200, 0],
          [1, 0, 0],
        ],
        [Math.asin(0.5), 1.1547005383792515e-200, 0],
      ),
      null,
    );
    assert.equal(functionView("ASIN", [[1, 1e-200, 0]], [Math.PI / 2, 0, 0]), null);
    assert.equal(functionView("ACOSH", [[1, 1e-200, 0]], [0, 0, 0]), null);
    assert.equal(functionView("ACOSH", [[0.5, 1e-200, 0]], [0, 0, 0]), null);
    assert.equal(functionView("ACOSH", [[1e200, 1]], [0, 0]), null);
  });

  // The radicand's rounding, the root's and the quotient's each widen the slope's bound.
  it("carries the root's rounding into the slope's bound", () => {
    const SLACK = 1 - 2 ** -20;
    const ROUNDINGS_CARRIED = 8;
    const bound = functionView("ASIN", [[0.5, 1e-310, 0]], [0, 0, 0])?.bounds()[1];
    const relative =
      bound === undefined ? 0 : (bound.uncertainty.mantissa * 2 ** (bound.uncertainty.exponent - bound.value.exponent)) / Math.abs(bound.value.mantissa);
    assert.ok(relative >= ROUNDINGS_CARRIED * Number.EPSILON * SLACK, String(relative));
  });

  it("bounds ACOS's lost coefficient below 0, as its slope runs", () => {
    const view = functionView("ACOS", [[0, 1e-310]], [Math.PI / 2, 0]);
    const bound = view?.bounds()[1];
    assert.ok(view !== null && view.trusted[1] === false && bound !== undefined && bound.value.mantissa < 0);
  });
});
