// The starts CCA's mode B runs after an orthogonal first column: each distinct column once, in order.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { distinctAfterFirst } from "../../src/engine/functions/distinctAfterFirst.ts";

describe("distinctAfterFirst", () => {
  it("drops a column equal to an earlier one, keeping the order of the rest", () => {
    const [a, b, c] = [
      [1, 2],
      [3, 4],
      [5, 6],
    ];
    assert.deepEqual(distinctAfterFirst([a, b, c, b, a, c, b]), [b, c]);
  });

  it("drops a column equal to the first, which is not itself returned", () => {
    assert.deepEqual(
      distinctAfterFirst([
        [0, 1, 0],
        [0, 1, 0],
        [1, 0, 0],
        [0, 1, 0],
      ]),
      [[1, 0, 0]],
    );
  });

  it("tells −0 from 0 and columns of other lengths apart, and counts NaN equal to NaN", () => {
    assert.deepEqual(distinctAfterFirst([[0], [-0], [0, 0], [NaN], [NaN]]), [[-0], [0, 0], [NaN]]);
  });

  it("answers no column for none or one", () => {
    assert.deepEqual(distinctAfterFirst([]), []);
    assert.deepEqual(distinctAfterFirst([[1, 2]]), []);
  });

  it("does not split on a separator: columns whose texts would join alike stay apart", () => {
    assert.deepEqual(distinctAfterFirst([[1], [12], [1, 2], [12]]), [[12], [1, 2]]);
  });

  it("returns copies, so a caller's change leaves the input alone", () => {
    const input = [[0], [1]];
    const [only = []] = distinctAfterFirst(input);
    only[0] = 9;
    assert.deepEqual(input, [[0], [1]]);
  });
});
