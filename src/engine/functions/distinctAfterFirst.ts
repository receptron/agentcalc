/** The columns after the first, without any column equal to an earlier one, the first included; in order.
 *  Entries compare as written, so −0 and 0 differ and NaN equals NaN: a deterministic run from equal starts
 *  ends equal, and the earlier is the one kept on a tie. */
export function distinctAfterFirst(columns: readonly (readonly number[])[]): number[][] {
  const seen = new Set<string>([columnKey(columns[0] ?? [])]);
  return columns.slice(1).flatMap((column) => {
    const key = columnKey(column);
    if (seen.has(key)) return [];
    seen.add(key);
    return [[...column]];
  });
}

const columnKey = (column: readonly number[]): string => column.map((value) => (Object.is(value, -0) ? "-0" : String(value))).join(",");
