// Rows a sheet's filter hides, and which totals leave them out. Excel leaves a filtered-out row out of
// SUBTOTAL with every function number, 1–11 as well as 101–111 (which add manually hidden rows), and out
// of AGGREGATE only with the options that leave hidden rows out (Microsoft's SUBTOTAL and AGGREGATE pages).

/** Rows `first` to `last`, 0-based, both included. */
export interface FilteredSpan {
  first: number;
  last: number;
}

export type FilteringTotal = { kind: "SUBTOTAL" } | { kind: "AGGREGATE"; skipsHiddenRows: boolean };

/** Whether `total` leaves out a row its sheet's filter hides. */
export const leavesFilteredRowsOut = (total: FilteringTotal): boolean => total.kind === "SUBTOTAL" || total.skipsHiddenRows;

/** `rows` as the fewest spans of consecutive rows, in order. */
export function filteredSpans(rows: Iterable<number>): FilteredSpan[] {
  const sorted = [...new Set(rows)].filter((row) => Number.isInteger(row) && row >= 0).toSorted((a, b) => a - b);
  const spans: FilteredSpan[] = [];
  sorted.forEach((row) => {
    const last = spans.at(-1);
    if (last !== undefined && last.last === row - 1) last.last = row;
    else spans.push({ first: row, last: row });
  });
  return spans;
}

/** Whether 0-based `row` is in one of `spans`. */
export const isInFilteredSpans = (spans: readonly FilteredSpan[] | undefined, row: number): boolean =>
  spans?.some(({ first, last }) => first <= row && row <= last) ?? false;
