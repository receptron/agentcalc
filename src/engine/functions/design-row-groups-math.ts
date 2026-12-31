/**
 * The rows of a design grouped by the key each row has, in the order each key first appears. Pure.
 */

/** The rows 0 to count − 1 grouped by `keyOf`, each group in the order its first row appears. */
export function rowsGroupedBy(count: number, keyOf: (row: number) => string): number[][] {
  const groups = new Map<string, number[]>();
  Array.from({ length: count }, (_, row) => row).forEach((row) => {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  });
  return [...groups.values()];
}

/** The rows of each distinct design row, in the order each first appears; an entry past a column's end reads as 0. */
export const designRowGroups = (design: readonly (readonly number[])[], rows: number): number[][] =>
  rowsGroupedBy(rows, (row) => JSON.stringify(design.map((column) => column[row] ?? 0)));
