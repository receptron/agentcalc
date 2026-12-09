/**
 * A workbook's Excel tables as its sheets store them (`{ name: "Sales", range: "A1:C10", totalsRow: true }`), read into
 * where each table's header, data and totals rows are and what its columns are called, with the tables that cannot be
 * used and why. The column names are the header row's cells, as in Excel. Pure.
 */

import { parseRangeBounds } from "./formulaRefs";
import { isValidName } from "./boundNames";
import { isAreaOnExcelGrid } from "./excelGrid";
import { storedValue } from "./bareCells";

/** One table a sheet stores: its header row is the first row of `range`, its totals row the last when `totalsRow`. */
export interface TableSpec {
  name: string;
  range: string;
  totalsRow?: boolean;
}

/** A table ready to be referred to. Rows and columns are 0-based. */
export interface Table {
  name: string;
  sheet: string;
  headerRow: number;
  firstDataRow: number;
  lastDataRow: number;
  /** The totals row, or null when the table has none. */
  totalsRow: number | null;
  firstCol: number;
  columns: string[];
}

/** A table that cannot be used, and why. */
interface TableProblem {
  name: string;
  sheet: string;
  reason: string;
}

/** Every usable table of a workbook, keyed by its upper-case name, and the ones that cannot be used. */
export interface TableSet {
  tables: ReadonlyMap<string, Table>;
  problems: TableProblem[];
}

/** What a sheet holds that this file reads: its tables, and the cells their header rows are. */
export interface TabledSheet {
  name: string;
  tables?: unknown;
  data: readonly (readonly unknown[] | undefined)[];
}

// Excel names a column whose header cell is empty `Column1`, `Column2`, … by its place in the table.
const UNNAMED_COLUMN = "Column";
// A second column of the same name is `Amount2`, then `Amount3`, as Excel renames it.
const FIRST_DUPLICATE_SUFFIX = 2;
// A header row and at least one data row.
const MIN_ROWS = 2;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const isTableSpec = (entry: unknown): entry is TableSpec =>
  isRecord(entry) &&
  typeof entry["name"] === "string" &&
  typeof entry["range"] === "string" &&
  (entry["totalsRow"] === undefined || typeof entry["totalsRow"] === "boolean");

/** The specs a sheet's `tables` holds, skipping anything not shaped like one. */
export const tableSpecsOf = (tables: unknown): TableSpec[] => (Array.isArray(tables) ? tables.filter(isTableSpec) : []);

/** A header cell's value as a column name: text as written, a number or logical as Excel shows it, "" for none or a formula. */
function headerText(value: unknown): string {
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number") return String(value);
  return typeof value === "string" && !value.startsWith("=") ? value : "";
}

/** The first spelling of `base` + a number from 2 up that `taken` does not hold. */
function freeSpelling(base: string, taken: ReadonlySet<string>): string {
  const suffix = { value: FIRST_DUPLICATE_SUFFIX };
  while (taken.has(`${base}${suffix.value}`.toUpperCase())) suffix.value += 1;
  return `${base}${suffix.value}`;
}

/** The column names of a header row: empty ones by place, a repeated one numbered, as Excel names them. */
export function columnNames(headers: readonly string[]): string[] {
  const taken = new Set<string>();
  return headers.map((header, index) => {
    const base = header === "" ? `${UNNAMED_COLUMN}${index + 1}` : header;
    const name = taken.has(base.toUpperCase()) ? freeSpelling(base, taken) : base;
    taken.add(name.toUpperCase());
    return name;
  });
}

// Excel keeps R and C for the row and column of R1C1 references (`R[1]C[1]`), so no table takes them.
const RESERVED_NAMES: ReadonlySet<string> = new Set(["R", "C"]);

/** `spec` on `sheet` as a table, or why it cannot be one. */
function tableOf(spec: TableSpec, sheet: TabledSheet): Table | string {
  if (!isValidName(spec.name) || RESERVED_NAMES.has(spec.name.toUpperCase()))
    return "a table name starts with a letter or _, then letters, digits, . and _, and is not a cell reference, R, C, TRUE or FALSE";
  const bounds = spec.range.includes("!") ? null : parseRangeBounds(spec.range.trim());
  if (bounds === null || !isAreaOnExcelGrid(bounds)) return `range "${spec.range}" is not a range such as A1:C10 on the table's own sheet`;
  const [top, bottom] = [Math.min(bounds.startRow, bounds.endRow) - 1, Math.max(bounds.startRow, bounds.endRow) - 1];
  const [left, right] = [Math.min(bounds.startCol, bounds.endCol), Math.max(bounds.startCol, bounds.endCol)];
  const totalsRow = spec.totalsRow === true ? bottom : null;
  if (bottom - top + 1 < MIN_ROWS + (totalsRow === null ? 0 : 1))
    return "a table needs a header row and at least one data row, and its totals row when it has one";
  const headers = Array.from({ length: right - left + 1 }, (_, offset) => headerText(storedValue(sheet.data[top]?.[left + offset])));
  const lastDataRow = totalsRow === null ? bottom : bottom - 1;
  return { name: spec.name, sheet: sheet.name, headerRow: top, firstDataRow: top + 1, lastDataRow, totalsRow, firstCol: left, columns: columnNames(headers) };
}

/** The last row a table covers. */
export const lastRowOf = (table: Table): number => table.totalsRow ?? table.lastDataRow;

/** The last column a table covers. */
export const lastColOf = (table: Table): number => table.firstCol + table.columns.length - 1;

/** Whether two tables share a cell. */
function overlaps(one: Table, other: Table): boolean {
  if (one.sheet.toUpperCase() !== other.sheet.toUpperCase()) return false;
  const rowsMeet = one.headerRow <= lastRowOf(other) && other.headerRow <= lastRowOf(one);
  return rowsMeet && one.firstCol <= lastColOf(other) && other.firstCol <= lastColOf(one);
}

/** Why `table` cannot join `tables`, or null. */
function clashOf(table: Table, tables: ReadonlyMap<string, Table>): string | null {
  if (tables.has(table.name.toUpperCase())) return `${table.name} is defined twice`;
  const overlapped = Array.from(tables.values()).find((other) => overlaps(table, other));
  return overlapped === undefined ? null : `it overlaps table ${overlapped.name}`;
}

/** The workbook's tables, the first of two spellings or two overlapping ranges kept. */
export function tableSetOf(sheets: readonly TabledSheet[]): TableSet {
  const tables = new Map<string, Table>();
  const problems: TableProblem[] = [];
  sheets.forEach((sheet) =>
    tableSpecsOf(sheet.tables).forEach((spec) => {
      const read = tableOf(spec, sheet);
      const reason = typeof read === "string" ? read : clashOf(read, tables);
      if (reason !== null) problems.push({ name: spec.name, sheet: sheet.name, reason });
      else if (typeof read !== "string") tables.set(read.name.toUpperCase(), read);
    }),
  );
  return { tables, problems };
}
