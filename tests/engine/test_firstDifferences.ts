import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { firstDifferences } from "./firstDifferences.ts";

const LIMIT = 5;

describe("firstDifferences", () => {
  it("finds nothing in equal grids, a number and its text counting as equal", () => {
    assert.deepEqual(firstDifferences([[1, "a"], [true]], [["1", "a"], ["true"]], LIMIT), []);
    assert.deepEqual(firstDifferences([], [], LIMIT), []);
  });

  it("reports cells row by row, 1-based, and a missing cell as undefined", () => {
    assert.deepEqual(
      firstDifferences(
        [[1, 2], [3]],
        [
          ["1", "x"],
          ["3", "4"],
        ],
        LIMIT,
      ),
      ['  Row 1, Col 2:\n    Expected: "2"\n    Actual:   "x"', '  Row 2, Col 2:\n    Expected: "undefined"\n    Actual:   "4"'],
    );
  });

  it("stops at the limit, keeping the first ones", () => {
    const expected = [Array.from({ length: 8 }, (_, col) => col)];
    const actual = [Array.from({ length: 8 }, () => "x")];
    const differences = firstDifferences(expected, actual, LIMIT);
    assert.equal(differences.length, LIMIT);
    assert.match(differences[0] ?? "", /Row 1, Col 1:/);
    assert.match(differences[LIMIT - 1] ?? "", /Row 1, Col 5:/);
  });

  it("treats a missing row as an empty one", () => {
    assert.deepEqual(firstDifferences([[1]], [], LIMIT), ['  Row 1, Col 1:\n    Expected: "1"\n    Actual:   "undefined"']);
  });
});
