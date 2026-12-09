/**
 * A structured reference spelled as an Excel file stores it: always with its table's name, `[#This Row]` for `@`, the
 * column names as the table spells them, and a name holding anything but letters, digits and `_` in its own brackets
 * with `'` before each of `[`, `]`, `#`, `'` and `@` (`Sales[[Unit Price]]`, `T[[Q'#1]]`). Pure.
 */

import type { StructuredSpecifier } from "./structuredReferenceSyntax";
import type { Table } from "./tables";

const PLAIN_COLUMN = /^[\p{L}\p{N}_]+$/u;
const ESCAPED = /['[\]#@]/gu;
// A bare table name stands for its data rows.
const DATA_ROWS = "#Data";

/** `name` in its brackets, its special characters escaped. */
const columnPart = (name: string): string => `[${name.replace(ESCAPED, "'$&")}]`;

/** The table's own spelling of the column `name` names (any case), or `name` when it has none. */
const tableSpelling = (table: Table, name: string): string => table.columns.find((column) => column.toUpperCase() === name.toUpperCase()) ?? name;

/** The column span as `[A]` or `[A]:[B]`, in the table's column order and spelling. */
function columnSpanPart(table: Table, columns: NonNullable<StructuredSpecifier["columns"]>): string {
  const [first, last] = [tableSpelling(table, columns.first), tableSpelling(table, columns.last)];
  const [left, right] = table.columns.indexOf(first) <= table.columns.indexOf(last) ? [first, last] : [last, first];
  return left === right ? columnPart(left) : `${columnPart(left)}:${columnPart(right)}`;
}

/** Whether the reference is one plain column, written in single brackets (`Sales[Amount]`). */
const isPlainColumn = ({ items, columns }: StructuredSpecifier): boolean =>
  items.length === 0 && columns !== null && columns.first.toUpperCase() === columns.last.toUpperCase() && PLAIN_COLUMN.test(columns.first);

/** `specifier` of `table` as an Excel file stores it. */
export function storedStructuredReference(table: Table, specifier: StructuredSpecifier): string {
  const { items, columns } = specifier;
  if (isPlainColumn(specifier) && columns !== null) return `${table.name}[${tableSpelling(table, columns.first)}]`;
  const parts = [...items.map((item) => `[${item}]`), ...(columns === null ? [] : [columnSpanPart(table, columns)])];
  if (parts.length === 0) return `${table.name}[${DATA_ROWS}]`;
  const [only] = parts;
  return parts.length === 1 && only !== undefined && items.length === 1 ? `${table.name}${only}` : `${table.name}[${parts.join(",")}]`;
}
