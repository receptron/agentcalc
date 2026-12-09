// The rows a filter counts as filtered. A file keeps no mark of what hid a row, only that it is hidden, so while a
// filter with a criterion is on Excel counts every hidden row inside its range as filtered: SUBTOTAL 1–11 skips it too.
// An AutoFilter range with no criterion leaves a hidden row hidden by hand (IronCalc's tables.xlsx, both cases).

import type { RowSpan } from "./types";

/** `span` cut to `range`, or null when they share no row. */
function clipped({ first, last }: RowSpan, range: RowSpan): RowSpan | null {
  const from = Math.max(first, range.first);
  const to = Math.min(last, range.last);
  return from <= to ? { first: from, last: to } : null;
}

/** `spans` as the fewest spans of consecutive rows, in order. */
export function mergedSpans(spans: readonly RowSpan[]): RowSpan[] {
  const merged: RowSpan[] = [];
  spans
    .toSorted((a, b) => a.first - b.first)
    .forEach(({ first, last }) => {
      const previous = merged.at(-1);
      if (previous !== undefined && first <= previous.last + 1) previous.last = Math.max(previous.last, last);
      else merged.push({ first, last });
    });
  return merged;
}

/** The rows a filter over `range` counts as filtered: those it hides (`filtered`) and each row of `hidden` inside `range`. */
export function filteredWithHiddenIn(filtered: readonly RowSpan[], hidden: readonly RowSpan[] | undefined, range: RowSpan): RowSpan[] {
  const inside = (hidden ?? []).flatMap((span) => clipped(span, range) ?? []);
  return inside.length === 0 ? [...filtered] : mergedSpans([...filtered, ...inside]);
}
