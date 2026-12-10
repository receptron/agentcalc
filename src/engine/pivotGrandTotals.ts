/**
 * A pivot's grand-total columns when it has column fields and several value fields. PIVOTBY leaves that
 * column blank for several value columns, as Excel's PIVOTBY does, but an Excel PivotTable draws a grand
 * total column per value field: that field's function over the row's source rows. The drawn table keeps
 * every other cell; the body of its last columns is replaced by a block of row totals, one GROUPBY per
 * value field (its header row dropped, its value column kept), which lists the row nodes in PIVOTBY's
 * order, subtotals included. Pure: formula text.
 */

/** The fields whose layout decides whether PIVOTBY draws the grand-total columns. */
export interface GrandTotalFields {
  columns: readonly string[];
  values: readonly string[];
}

/** LET bindings, each `name,value,` in order, and the expression after them. */
export interface LetTail {
  bindings: string;
  result: string;
}

/** Whether PIVOTBY leaves the pivot's grand-total columns blank: column fields and more than one value field. */
export const leavesGrandTotalsBlank = (fields: GrandTotalFields): boolean => fields.columns.length > 0 && fields.values.length > 1;

/** A GROUPBY's value column below its header row. */
const rowTotals = (groupBy: string): string => `TAKE(DROP(${groupBy},1),,-1)`;

/** The table `table` draws with the body of its last `totals.length` columns replaced by the GROUPBY calls' row
 *  totals, side by side. A table that is one error (its top-left cell, a label otherwise, is one) stays that error;
 *  AND makes the test one value, so IF answers one branch whole rather than cell by cell. */
export function grandTotalsFilled(table: string, totals: readonly string[]): LetTail {
  const count = totals.length;
  const block = `HSTACK(${totals.map(rowTotals).join(",")})`;
  const headers = `DROP(TAKE(pivot_drawn_table,,-${count}),-ROWS(pivot_row_totals))`;
  const filled = `HSTACK(DROP(pivot_drawn_table,,-${count}),VSTACK(${headers},pivot_row_totals))`;
  return {
    bindings: `pivot_drawn_table,${table},pivot_row_totals,${block},`,
    result: `IF(AND(ISERROR(TAKE(pivot_drawn_table,1,1))),pivot_drawn_table,${filled})`,
  };
}
