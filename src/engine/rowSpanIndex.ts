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

/** The rows `spans` hold as the fewest runs of whole rows, in order: a span holds the whole rows between its bounds, and
 *  spans that overlap or adjoin are one run. */
export function wholeRowRuns(spans: readonly RowSpan[]): RowSpan[] {
  const runs: RowSpan[] = [];
  spans
    .map(({ first, last }) => ({ first: Math.ceil(first), last: Math.floor(last) }))
    .filter(({ first, last }) => first <= last)
    .toSorted((a, b) => a.first - b.first)
    .forEach(({ first, last }) => {
      const previous = runs.at(-1);
      if (previous !== undefined && first <= previous.last + 1) previous.last = Math.max(previous.last, last);
      else runs.push({ first, last });
    });
  return runs;
}

/** The last row of the run of rows `runs` (from `wholeRowRuns`) hold or leave alike from whole row `row`: through the run
 *  holding it, or up to the next run; Infinity past every run. */
export function runEndIn(runs: readonly RowSpan[], row: number): number {
  const index = lastStartingBy(runs, row, 0, runs.length - 1);
  const holding = runs[index];
  if (holding !== undefined && row <= holding.last) return holding.last;
  const next = runs[index + 1];
  return next === undefined ? Infinity : next.first - 1;
}
