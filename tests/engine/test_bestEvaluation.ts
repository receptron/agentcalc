// The objective that keeps the best point a search evaluated.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { trackingBest } from "../../src/engine/functions/best-evaluation-math.ts";
import type { ValueAndGradient } from "../../src/engine/functions/projected-bfgs-math.ts";

const VALUES = new Map<number, number>([
  [1, 3],
  [2, 1],
  [3, 2],
  [4, Number.NaN],
  [5, Number.NEGATIVE_INFINITY],
]);
const table = (x: number[]): ValueAndGradient => ({ value: VALUES.get(x[0] ?? 0) ?? Number.POSITIVE_INFINITY, gradient: [x[0] ?? 0] });
const START = { x: [0], value: 4 };

describe("tracking the best evaluation", () => {
  it("keeps the lowest finite value asked for, not the last, and passes each answer through", () => {
    const tracked = trackingBest(table, START);
    const answers = [1, 2, 3].map((x) => tracked.watched([x]));
    assert.deepEqual(
      answers,
      [1, 2, 3].map((x) => table([x])),
    );
    assert.deepEqual(tracked.best(), { x: [2], value: 1 });
  });

  it("keeps the start where nothing is lower, and never a value that is not finite", () => {
    const tracked = trackingBest(table, { x: [0], value: 0.5 });
    [1, 2, 4, 5, 6].forEach((x) => tracked.watched([x]));
    assert.deepEqual(tracked.best(), { x: [0], value: 0.5 });
  });

  it("holds its own copy of the point, whatever the search does to its array", () => {
    const tracked = trackingBest(table, START);
    const point = [2];
    tracked.watched(point);
    point[0] = 1;
    assert.deepEqual(tracked.best().x, [2]);
  });
});
