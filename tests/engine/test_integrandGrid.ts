// The any-body INTEG.TEXT check compares INTEGRATE with F(b) − F(a) only where f is moderate across [a, b]: these pin
// the poles its grid steps over, and the intervals it still checks.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { finiteAcross, moderateGrid, peaks } from "./integrandGrid.ts";
import { derivativeMatches, integralMatches, integralOf } from "./symbolicIntegralChecks.ts";

// INTEG_SEED=876244 drew TAN(−x)³ on [2.38, 0.64]: the integral diverges at π/2 (mpmath), and F(b) − F(a) is its
// principal value, which no quadrature is a check on.
describe("the any-body check skips a pole its grid steps over (#1023)", () => {
  const body = "(TAN((x * -1)))^3";

  it("skips TAN(−x)³ on [2.38, 0.64], though f is moderate at every grid point, and keeps F' = f", () => {
    assert.notEqual(moderateGrid(body, 2.38, 0.64), undefined);
    assert.equal(finiteAcross(body, 2.38, 0.64), false);
    const text = integralOf(body);
    assert.ok(typeof text === "string" && derivativeMatches(body, text, 2.38), `F' of ${String(text)}`);
  });

  it("skips a simple pole the first finer grids also step over, down to a small weight", () => {
    assert.equal(finiteAcross("TAN(x)", 2.38, 0.64), false);
    assert.equal(finiteAcross("x^-1", -2.65, 0.29), false);
    assert.equal(finiteAcross("0.5/(3*x)", -3.93, 4), false);
  });

  it("skips a pole beside a peak of |f| below the largest", () => {
    assert.equal(finiteAcross("(3*x)^2 + 1/x", -3.93, 4), false);
  });

  it("follows a pole past a lower peak, and on through the finer grids from an end or a peak below 1", () => {
    // The third peak's first finer grid has its largest |f| at its second peak, the one beside the pole.
    assert.equal(finiteAcross("(3*x)^2 + 1/(x-3)", -3.93, 4), false);
    assert.equal(finiteAcross("(3*x)^2 + 1/(x-3)", 4, -3.93), false);
    assert.equal(finiteAcross("1/x", -0.03, 3.94), false);
    assert.equal(finiteAcross("1/x", 3.94, -0.03), false);
    assert.equal(finiteAcross("0.5/((3^3)*x)", -3.93, 4), false);
  });

  it("samples GRID + 1 points from a to b and refuses an error or a value of size 10^6 at any of them", () => {
    const grid = moderateGrid("x", 0, 40);
    const integers = Array.from({ length: 41 }, (_, k) => k);
    assert.deepEqual(grid, { points: integers, values: integers });
    assert.equal(moderateGrid("1/x", -1, 1), undefined);
    assert.equal(finiteAcross("1/x", -1, 1), false);
    ["1000000*x", "-1000000*x", "1000000*(1 - x)", "-1000000*(1 - x)"].forEach((end) => assert.equal(finiteAcross(end, 0, 1), false, end));
    ["999999*x", "-999999*(1 - x)"].forEach((end) => assert.equal(finiteAcross(end, 0, 1), true, end));
  });

  it("skips a pole where f is negative on both sides", () => {
    assert.deepEqual(peaks([-1, -3, -2]), [1]);
    // A pole midway between two samples gives them equal |f|: the first of the two is the peak.
    assert.deepEqual(peaks([1, 2, 2, 1]), [1]);
    assert.equal(finiteAcross("-1/(x^2)", -3.93, 4), false);
  });

  it("skips a pole in the grid's last or first cell", () => {
    assert.deepEqual(peaks([3, 2, 1]), [0]);
    assert.deepEqual(peaks([1, 2, 3]), [2]);
    assert.equal(finiteAcross("(TAN(x))^3", -1.38, 1.59), false);
    assert.equal(finiteAcross("(TAN(x))^3", 1.59, -1.38), false);
  });

  it("still checks an interval clear of the pole", () => {
    assert.equal(finiteAcross(body, 0.64, 1.5), true);
    assert.equal(finiteAcross("(TAN(x))^3", -1.38, 1.5), true);
    assert.equal(finiteAcross("1/(x^2 + 1)", -1, 1), true);
    const text = integralOf(body);
    assert.ok(typeof text === "string" && integralMatches(body, text, 0.64, 1.5), String(text));
  });
});
