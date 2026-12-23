import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { columnLength, lengthTimesPowerOfTwo, longerFirst } from "../../src/engine/functions/columnLength.ts";

const SMALLEST_SUBNORMAL = Number.MIN_VALUE;
const ZERO = { mantissa: 0, exponent: 0 };

describe("columnLength", () => {
  it("measures a column in the normal range as euclidean does", () => {
    assert.deepEqual(columnLength([3, 4]), { mantissa: 5, exponent: 0 });
    assert.deepEqual(columnLength([0, 0]), { mantissa: 0, exponent: 0 });
    assert.deepEqual(columnLength([]), { mantissa: 0, exponent: 0 });
  });

  it("keeps the digits of a subnormal column's length until it is scaled", () => {
    const length = columnLength([SMALLEST_SUBNORMAL, SMALLEST_SUBNORMAL]);
    assert.equal(lengthTimesPowerOfTwo(length, 0), SMALLEST_SUBNORMAL);
    assert.equal(lengthTimesPowerOfTwo(length, 1074), Math.SQRT2);
  });

  it("orders lengths longest first across scales, 0 last", () => {
    const lengths = [[0], [SMALLEST_SUBNORMAL], [2 * SMALLEST_SUBNORMAL, SMALLEST_SUBNORMAL], [1]].map(columnLength);
    const order = lengths.map((_, index) => index).toSorted((left, right) => longerFirst(lengths[left] ?? ZERO, lengths[right] ?? ZERO));
    assert.deepEqual(order, [3, 2, 1, 0]);
    assert.equal(longerFirst(columnLength([1]), columnLength([-1])), 0);
  });
});
