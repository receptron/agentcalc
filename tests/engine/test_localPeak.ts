// The strict-local-maximum test the spike families' fits pass: central differences and the Newton step to the peak.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { centralDerivatives, movingCoordinates, onCoordinates, stepToMaximum } from "../../src/engine/functions/local-peak-math.ts";

const STEP = 1e-4;
const close = (actual: number, expected: number, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} vs ${expected}`);

describe("centralDerivatives", () => {
  it("find a quadratic's gradient and Hessian at the origin", () => {
    // f = 3 + 2a − b − a² − 3b² + ab: gradient (2, −1), Hessian [[−2, 1], [1, −6]].
    const f = ([a = 0, b = 0]: number[]) => 3 + 2 * a - b - a * a - 3 * b * b + a * b;
    const { gradient, hessian } = centralDerivatives(f, 2, STEP);
    [2, -1].forEach((g, i) => close(gradient[i] ?? Number.NaN, g));
    [
      [-2, 1],
      [1, -6],
    ].forEach((row, i) => row.forEach((h, j) => close(hessian[i]?.[j] ?? Number.NaN, h)));
  });

  it("answer NaN entries where the function is not finite nearby", () => {
    const { hessian } = centralDerivatives(([a = 0]) => (a > 0 ? Number.NEGATIVE_INFINITY : -a * a), 1, STEP);
    assert.ok(!Number.isFinite(hessian[0]?.[0] ?? 0));
  });
});

describe("stepToMaximum", () => {
  it("step from a point to a concave quadratic's maximum", () => {
    // The maximum of 2a − b − a² − 3b² + ab is where the gradient vanishes: a = 1, b = 0.
    const step = stepToMaximum({
      gradient: [2, -1],
      hessian: [
        [-2, 1],
        [1, -6],
      ],
    });
    assert.ok(step !== null);
    close(step[0] ?? Number.NaN, 1);
    close(step[1] ?? Number.NaN, 0);
  });

  it("answer no step at a saddle, a minimum, a flat direction or a non-finite entry", () => {
    const cases = [
      [
        [-1, 0],
        [0, 1],
      ],
      [
        [1, 0],
        [0, 1],
      ],
      [
        [-1, 0],
        [0, 0],
      ],
      [
        [-1, Number.NaN],
        [Number.NaN, -1],
      ],
    ];
    cases.forEach((hessian) => assert.equal(stepToMaximum({ gradient: [0, 0], hessian }), null, JSON.stringify(hessian)));
    assert.equal(stepToMaximum({ gradient: [Number.POSITIVE_INFINITY], hessian: [[-1]] }), null);
  });
});

describe("movingCoordinates", () => {
  // f changes along a, not at all along b, by rounding only along c, and leaves its domain along d.
  const f = ([a = 0, b = 0, c = 0, d = 0]: number[]) => (d < 0 ? Number.NaN : 5 - a * a + 0 * b + c * 1e-30);

  it("keep a coordinate the function changes along, or leaves its domain along, and drop a flat one", () => {
    assert.deepEqual(movingCoordinates(f, 4, STEP, 1e-15), [0, 3]);
  });

  it("count a change no larger than the noise as none, and every coordinate when the noise is not finite", () => {
    assert.deepEqual(movingCoordinates(f, 4, STEP, 1), [3]);
    assert.deepEqual(movingCoordinates(f, 4, STEP, Number.NaN), [0, 1, 2, 3]);
  });

  it("answer no coordinates for none", () => {
    assert.deepEqual(
      movingCoordinates(() => 0, 0, STEP, 0),
      [],
    );
  });
});

describe("onCoordinates", () => {
  it("call the function with the given coordinates set and the rest at 0", () => {
    const seen: number[][] = [];
    const f = (u: number[]) => (seen.push(u), u.reduce((sum, x) => sum + x, 0));
    assert.equal(onCoordinates(f, 4, [3, 1])([7, 2]), 9);
    assert.deepEqual(seen, [[0, 2, 0, 7]]);
  });

  it("let the step to a maximum ignore a flat direction it would otherwise fail on", () => {
    const f = ([a = 0, b = 0]: number[]) => -(a * a) + 0 * b;
    assert.equal(stepToMaximum(centralDerivatives(f, 2, STEP)), null);
    const moving = movingCoordinates(f, 2, STEP, 1e-15);
    assert.deepEqual(
      stepToMaximum(centralDerivatives(onCoordinates(f, 2, moving), moving.length, STEP))?.map((x) => Math.abs(x) < 1e-6),
      [true],
    );
  });
});
