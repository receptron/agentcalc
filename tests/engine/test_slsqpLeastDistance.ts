import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isLeastDistanceUnresolved } from "../../src/engine/functions/slsqp-least-distance-math.ts";

// The squared distance at which fac = 1/(1 + ‖z‖²) meets the rounding share for `coordinates`.
const edge = (coordinates: number): number => 1 / (4 * Number.EPSILON * (coordinates + 1)) - 1;

describe("isLeastDistanceUnresolved", () => {
  it("resolves no distance, small distances, and distances short of the rounding share", () => {
    [0, -0, 1, 2 ** 20, 2 ** 40, edge(2) / 2].forEach((distance) => assert.equal(isLeastDistanceUnresolved(distance, 2), false, String(distance)));
  });

  it("does not resolve the distance exactly at the share", () => {
    assert.equal(1 / (1 + edge(2)), 12 * Number.EPSILON);
    assert.equal(isLeastDistanceUnresolved(edge(2), 2), true);
  });

  it("does not resolve distances at or past the share, nor one that is infinite", () => {
    [edge(2) * 2, 2 ** 60, Number.MAX_VALUE, Infinity].forEach((distance) => assert.equal(isLeastDistanceUnresolved(distance, 2), true, String(distance)));
  });

  it("widens the share with the coordinates", () => {
    const between = (edge(1) + edge(9)) / 2;
    assert.equal(isLeastDistanceUnresolved(between, 1), false);
    assert.equal(isLeastDistanceUnresolved(between, 9), true);
  });

  it("counts a rounded negative distance as 0 and a distance that is not a number as unresolved", () => {
    assert.equal(isLeastDistanceUnresolved(-1e-300, 2), false);
    assert.equal(isLeastDistanceUnresolved(-1, 0), false);
    assert.equal(isLeastDistanceUnresolved(Number.NaN, 2), true);
  });
});
