/**
 * The data QUERY reads, made ready for a query: header rows split off and joined into one header per
 * column, and each column given the type most of its cells have. Google documents that the cells of
 * another type in a column are null; so are blanks and errors.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { QueryValue } from "./queryParse";
import { isBlankElement } from "../blankElement";

export type ColumnType = "number" | "string" | "boolean";

export interface TypedColumn {
  id: string;
  header: string;
  type: ColumnType;
}

export interface TypedTable {
  columns: TypedColumn[];
  rows: QueryValue[][];
}

/** Ties go to the first of these. */
const TYPE_PREFERENCE: readonly ColumnType[] = ["number", "string", "boolean"];

function valueOf(cell: CellValue | undefined): QueryValue {
  if (cell === undefined || cell === "" || isSpreadsheetErrorValue(cell)) return null;
  return isBlankElement(cell) ? 0 : cell;
}

const typeOfValue = (value: QueryValue): ColumnType | null => (value === null ? null : (TYPE_PREFERENCE.find((type) => typeof value === type) ?? null));

/** The type most of `values` have, number when there are none. */
export function majorityType(values: QueryValue[]): ColumnType {
  const counts = TYPE_PREFERENCE.map((type) => values.filter((value) => typeOfValue(value) === type).length);
  const most = Math.max(...counts);
  return TYPE_PREFERENCE[counts.indexOf(most)] ?? "number";
}

/** Whether a first row is a header: text (or blank) throughout, text somewhere, and above some column
 *  whose other cells are mostly not text. Sheets guesses headers too; this is the rule used here. */
export function guessHeaderRows(cells: CellArray): number {
  const [first, ...rest] = cells;
  if (!first || rest.length === 0) return 0;
  const firstValues = first.map(valueOf);
  if (!firstValues.every((value) => value === null || typeof value === "string")) return 0;
  if (!firstValues.some((value) => typeof value === "string")) return 0;
  const width = first.length;
  const columnTypes = Array.from({ length: width }, (_, col) => majorityType(rest.map((row) => valueOf(row[col]))));
  return columnTypes.some((type, col) => type !== "string" && rest.some((row) => valueOf(row[col]) !== null)) ? 1 : 0;
}

const headerText = (headerRows: CellArray, col: number): string =>
  headerRows
    .map((row) => valueOf(row[col]))
    .filter((value) => value !== null)
    .map(String)
    .join(" ");

/** `cells` as a typed table, with `headerRows` rows of headers (guessed when null). */
export function typedTable(cells: CellArray, columnIds: string[], headerRows: number | null): TypedTable {
  const headerCount = Math.min(headerRows ?? guessHeaderRows(cells), cells.length);
  const header = cells.slice(0, headerCount);
  const data = cells.slice(headerCount).map((row) => columnIds.map((_, col) => valueOf(row[col])));
  const columns = columnIds.map((id, col): TypedColumn => ({ id, header: headerText(header, col), type: majorityType(data.map((row) => row[col] ?? null)) }));
  const rows = data.map((row) => row.map((value, col) => (typeOfValue(value) === columns[col]?.type ? value : null)));
  return { columns, rows };
}
