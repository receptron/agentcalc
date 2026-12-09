// The rows a filter counts as filtered: the ones it hides, and each row hidden by hand inside its range.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filteredWithHiddenIn, mergedSpans } from "../../src/engine/filterRangeRows.ts";
import { isRowHiddenIn } from "../../src/engine/hiddenRows.ts";
import type { RowSpan } from "../../src/engine/types.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const span = (first: number, last: number): RowSpan => ({ first, last });
const EVERY_ROW_BELOW_HEADER = span(1, Number.POSITIVE_INFINITY);

const spans = (next: Random): RowSpan[] =>
  Array.from({ length: Math.floor(next() * 4) }, () => {
    const first = Math.floor(next() * 20);
    return span(first, first + Math.floor(next() * 4));
  });

describe("mergedSpans", () => {
  it("joins overlapping and touching spans, in order", () => {
    assert.deepEqual(mergedSpans([span(7, 8), span(1, 2), span(3, 3), span(2, 5)]), [span(1, 5), span(7, 8)]);
    assert.deepEqual(mergedSpans([span(1, 9), span(2, 3)]), [span(1, 9)]);
  });

  it("gives nothing for nothing, and leaves its input alone", () => {
    assert.deepEqual(mergedSpans([]), []);
    const input = [span(4, 4), span(1, 1)];
    mergedSpans(input);
    assert.deepEqual(input, [span(4, 4), span(1, 1)]);
  });
});

describe("filteredWithHiddenIn", () => {
  it("adds the hidden rows inside the range to the filtered ones", () => {
    assert.deepEqual(filteredWithHiddenIn([span(1, 1), span(4, 4)], [span(5, 5)], span(1, 5)), [span(1, 1), span(4, 5)]);
    assert.deepEqual(filteredWithHiddenIn([], [span(2, 3)], EVERY_ROW_BELOW_HEADER), [span(2, 3)]);
  });

  it("leaves out hidden rows above or below the range, and cuts a span that crosses it", () => {
    assert.deepEqual(filteredWithHiddenIn([span(3, 3)], [span(0, 0), span(9, 12)], span(1, 8)), [span(3, 3)]);
    assert.deepEqual(filteredWithHiddenIn([], [span(0, 4), span(7, 20)], span(1, 8)), [span(1, 4), span(7, 8)]);
  });

  it("is the filtered rows alone without hidden rows, or with an empty range", () => {
    assert.deepEqual(filteredWithHiddenIn([span(2, 2)], undefined, span(1, 9)), [span(2, 2)]);
    assert.deepEqual(filteredWithHiddenIn([span(2, 2)], [], span(1, 9)), [span(2, 2)]);
    assert.deepEqual(filteredWithHiddenIn([span(2, 2)], [span(1, 9)], span(5, 4)), [span(2, 2)]);
    assert.deepEqual(filteredWithHiddenIn([], undefined, span(1, 9)), []);
  });

  it("filters a row exactly when it is filtered or hidden inside the range, for generated spans", () => {
    const seed = 1346;
    const random = seededRandom(seed);
    Array.from({ length: 300 }).forEach(() => {
      const [filtered, hidden] = [mergedSpans(spans(random)), spans(random)];
      const first = Math.floor(random() * 6);
      const range = span(first, first + Math.floor(random() * 20));
      const result = filteredWithHiddenIn(filtered, hidden, range);
      assert.deepEqual(result, mergedSpans(result), `seed ${seed}: spans stay merged`);
      Array.from({ length: 30 }, (_, row) => row).forEach((row) => {
        const inRange = range.first <= row && row <= range.last;
        const expected = isRowHiddenIn(filtered, row) || (inRange && isRowHiddenIn(hidden, row));
        assert.equal(isRowHiddenIn(result, row), expected, `seed ${seed}, row ${row}`);
      });
    });
  });
});
