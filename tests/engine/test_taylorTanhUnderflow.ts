/**
 * TAYLOR of TANH whose coefficient is below the normal doubles, read by a later large factor (#737): a consumer that
 * lifts it keeps its plain answer only within the function's scaled bound, and answers #NUM! otherwise.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionView } from "../../src/engine/functions/taylor-function-bounds.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";

const NUM = ["#NUM!"];

const answerOf = (body: string, order: number): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]);

describe("TAYLOR of TANH, bounded by t′ = a′·sech² from a scaled slope (#737)", () => {
  it("refuses a lifted lost coefficient, at 0, away from it and where the slope is below the doubles", () =>
    [
      ["1E300*TANH(1E-120*x)", 3],
      ["1E300*TANH(0.5+1E-200*x)", 2],
      ["1E300*TANH(20+1E-307*x)", 1],
      ["1E300*TANH(370+x)", 1],
      ["1E300*TANH(400+x)", 1],
      ["1E300*TANH(-400+x)", 1],
      ["1E300*TANH(400+x^2)", 2],
      ["1E300*TANH(720+1E100*x)", 1],
    ].forEach(([body, order]) => assert.deepEqual(answerOf(String(body), Number(order)), NUM, String(body))));

  it("keeps the unlifted call, structural zeros, a cancellation of equal calls and what the slope's bound holds", () => {
    assert.deepEqual(answerOf("TANH(400+x)", 1), [1, 0]);
    assert.deepEqual(answerOf("TANH(0.5+1E-200*x)", 2), [0.46211715726000974, 7.864477329658937e-201, 0]);
    assert.deepEqual(answerOf("1E300*TANH(400+x^2)", 1), [1e300, 0]);
    assert.deepEqual(answerOf("1E300*TANH(1E-200*x^2)", 4), [0, 0, 9.99999999999978e99, 0, 0]);
    assert.deepEqual(answerOf("1E300*TANH(1E-310*x)", 1), [0, 9.999999999999969e-11]);
    assert.deepEqual(answerOf("1E300*TANH(1E-310+x)", 1), [9.999999999999969e-11, 1e300]);
    assert.deepEqual(answerOf("1E300*TANH(400+1E39*x)", 1), [1e300, 1.4671498336710343e-8]);
    assert.deepEqual(answerOf("1E300*TANH(400+1E39*x^2)", 2), [1e300, 0, 1.4671498336710343e-8]);
    assert.deepEqual(answerOf("1E300*TANH(750+x)", 1), [1e300, 0]);
    assert.deepEqual(answerOf("1E300*(TANH(x)-TANH(x))", 1), [0, 0]);
    assert.deepEqual(answerOf("1*TANH(0.5+1.6E-160*x)", 3), [0.46211715726000974, 1.2583163727454714e-160, -9.303e-321, 0]);
  });
});

describe("functionView of TANH", () => {
  it("bounds the slope above 0 at both saturations, and is null past EXP's range or for another arity", () => {
    [400, -400].forEach((a0) => {
      const bound = functionView("TANH", [[a0, 1]], [Math.sign(a0), 0])?.bounds()[1];
      assert.ok(bound !== undefined && bound.value.mantissa > 0, String(a0));
    });
    assert.equal(functionView("TANH", [[1e10, 1]], [1, 0]), null);
    assert.equal(
      functionView(
        "TANH",
        [
          [0.5, 1e-310],
          [1, 0],
        ],
        [Math.tanh(0.5), 0],
      ),
      null,
    );
  });
});
