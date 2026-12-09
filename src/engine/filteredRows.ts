// Which rows SUBTOTAL and AGGREGATE leave out. Excel leaves a row its filter hides out of SUBTOTAL with every
// function number, 1–11 as well as 101–111, and a row hidden by hand only with 101–111; AGGREGATE leaves out
// both only with the options that ignore hidden rows (Microsoft's SUBTOTAL and AGGREGATE pages).

import type { RowHiding, RowSpan } from "./types";

/** A total, and whether its function number or options leave hidden rows out. */
export interface FilteringTotal {
  kind: "SUBTOTAL" | "AGGREGATE";
  skipsHiddenRows: boolean;
}

/** Whether `total` leaves out a row hidden as `hiding` says. */
export function leavesRowOut(total: FilteringTotal, hiding: RowHiding): boolean {
  if (hiding === "shown") return false;
  return total.skipsHiddenRows || (hiding === "filtered" && total.kind === "SUBTOTAL");
}

/** `rows` as the fewest spans of consecutive rows, in order. */
export function filteredSpans(rows: Iterable<number>): RowSpan[] {
  const sorted = [...new Set(rows)].filter((row) => Number.isInteger(row) && row >= 0).toSorted((a, b) => a - b);
  const spans: RowSpan[] = [];
  sorted.forEach((row) => {
    const last = spans.at(-1);
    if (last !== undefined && last.last === row - 1) last.last = row;
    else spans.push({ first: row, last: row });
  });
  return spans;
}
