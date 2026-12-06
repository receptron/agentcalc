/**
 * Which sheet a written sheet name names. Excel compares sheet names without case, so `data!A1`
 * reaches the sheet named Data.
 */

const folded = (name: string): string => name.toLowerCase();

/** A sheet name as written in a formula, read as the workbook names it: a quoted name without its quotes, a doubled quote as one. */
export const unquotedSheetName = (written: string): string => (written.startsWith("'") ? written.slice(1, -1).replaceAll("''", "'") : written);

/** Whether two sheet names name the same sheet. */
export const sameSheetName = (left: string, right: string): boolean => left === right || folded(left) === folded(right);

/** The sheet among `names` that `written` names: the one spelled exactly so, else the first equal to
 *  it without case; null for none. Excel forbids two names that differ only in case; where a workbook
 *  has them anyway, each exact spelling still reaches its own sheet. */
export function sheetNameMatching(names: readonly string[], written: string): string | null {
  if (names.includes(written)) return written;
  return names.find((name) => sameSheetName(name, written)) ?? null;
}

/** The index in `names` of the sheet `written` names, or -1. */
export function sheetIndexMatching(names: readonly string[], written: string): number {
  const name = sheetNameMatching(names, written);
  return name === null ? -1 : names.indexOf(name);
}
