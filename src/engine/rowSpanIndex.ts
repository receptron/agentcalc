// A sheet's hidden or filtered row spans, sorted and joined where they overlap, so whether a row is in one of them
// costs a binary search: SUBTOTAL and AGGREGATE ask it of every row of a reference, and a sheet may hide every other row.

import type { RowSpan } from "./types";

/** `spans` that hold a row, in order of first row, those that overlap joined; a row is in one of these exactly when it
 *  is in one of `spans`. */
export function joinedSpans(spans: readonly RowSpan[]): RowSpan[] {
  const joined: RowSpan[] = [];
  spans
    .filter(({ first, last }) => first <= last)
    .toSorted((a, b) => a.first - b.first)
    .forEach(({ first, last }) => {
      const previous = joined.at(-1);
      if (previous !== undefined && first <= previous.last) previous.last = Math.max(previous.last, last);
      else joined.push({ first, last });
    });
  return joined;
}

/** The index of the last of `joined` starting at or before `row` within `[low, high]`, or `low - 1` when none does. */
function lastStartingBy(joined: readonly RowSpan[], row: number, low: number, high: number): number {
  if (low > high) return low - 1;
  const middle = Math.floor((low + high) / 2);
  const span = joined[middle];
  return span !== undefined && span.first <= row ? lastStartingBy(joined, row, middle + 1, high) : lastStartingBy(joined, row, low, middle - 1);
}

/** Whether `row` is in one of `joined` (from `joinedSpans`). */
export function isInJoined(joined: readonly RowSpan[], row: number): boolean {
  const candidate = joined[lastStartingBy(joined, row, 0, joined.length - 1)];
  return candidate !== undefined && row <= candidate.last;
}

/** The last row of the spans of `joined` from `index` on that follow one another with no row between. */
function lastAdjoining(joined: readonly RowSpan[], index: number): number {
  let last = index;
  // A loop, not recursion: a sheet may hide row after row, each a span of its own.
  while (joined[last + 1]?.first === (joined[last]?.last ?? 0) + 1) last += 1;
  return joined[last]?.last ?? 0;
}

/** The last row of the run `row` begins in `joined`: through the spans holding it, or up to the next span; Infinity
 *  past every span. */
export function runEndInJoined(joined: readonly RowSpan[], row: number): number {
  const index = lastStartingBy(joined, row, 0, joined.length - 1);
  const holding = joined[index];
  if (holding !== undefined && row <= holding.last) return lastAdjoining(joined, index);
  const next = joined[index + 1];
  return next === undefined ? Infinity : next.first - 1;
}
