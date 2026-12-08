/**
 * A sheet's `pivots` as written by the tool: each a source range whose first row names the fields, the
 * cell it is placed at, row and column fields, and value fields each with its own function. An entry that
 * cannot be read is left out and named, so a workbook is never refused for one. Pure.
 */

import { isRecord } from "./guards";
import { parseRangeBounds, parseSingleCellRef } from "./formulaRefs";
import type { CellCoordinates } from "./cellCoordinates";
import { indexToColumn } from "./parser";
import { isOnExcelGrid } from "./excelGrid";
import { readPivotFilters, type PivotFilter } from "./pivotFilters";

/** The aggregations a pivot's value fields take: the functions Excel's value field settings offer. */
export const PIVOT_FUNCTIONS = ["SUM", "COUNT", "COUNTA", "AVERAGE", "MAX", "MIN", "PRODUCT", "MEDIAN", "STDEV.S", "STDEV.P", "VAR.S", "VAR.P"] as const;

export type PivotFunction = (typeof PIVOT_FUNCTIONS)[number];

const DEFAULT_FUNCTION: PivotFunction = "SUM";

export interface PivotTable {
  /** The source range as written, its sheet prefix (`Data!`) included when given. */
  source: string;
  /** The anchor cell (`H2`, its `$` dropped), and where it is. */
  at: string;
  anchor: CellCoordinates;
  rows: string[];
  columns: string[];
  values: string[];
  /** Each value field's function, in the order of `values`. */
  functions: PivotFunction[];
  /** The report filters, shown above the table; empty when there are none. */
  filters: PivotFilter[];
}

export interface PivotReading {
  pivots: PivotTable[];
  problems: string[];
}

const isPivotFunction = (name: string): name is PivotFunction => PIVOT_FUNCTIONS.some((each) => each === name);

/** A list of field names, or null when it is not one: every entry non-empty text. */
function fieldNames(raw: unknown): string[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const names = raw.filter((name): name is string => typeof name === "string" && name.trim() !== "");
  return names.length === raw.length ? names.map((name) => name.trim()) : null;
}

interface ValueField {
  field: string;
  aggregation: PivotFunction | null;
}

/** A value field `{field, function}` (a bare name takes SUM); null when it cannot be read. */
function valueField(raw: unknown): ValueField | null {
  if (typeof raw === "string") return raw.trim() === "" ? null : { field: raw.trim(), aggregation: DEFAULT_FUNCTION };
  if (!isRecord(raw) || typeof raw["field"] !== "string" || raw["field"].trim() === "") return null;
  const written = raw["function"] ?? DEFAULT_FUNCTION;
  const name = typeof written === "string" ? written.trim().toUpperCase() : "";
  return { field: raw["field"].trim(), aggregation: isPivotFunction(name) ? name : null };
}

/** Why the value fields cannot be read, or their names and their functions. */
function valuesOf(raw: unknown): Pick<PivotTable, "values" | "functions"> | string {
  const fields = Array.isArray(raw) ? raw.map(valueField) : [];
  if (fields.length === 0) return '"values" must list at least one field';
  if (fields.some((field) => field === null)) return '"values" holds an entry that is no {"field", "function"}';
  if (fields.some((field) => field?.aggregation === null)) return `a value function must be one of ${PIVOT_FUNCTIONS.join(", ")}`;
  return { values: fields.map((field) => field?.field ?? ""), functions: fields.map((field) => field?.aggregation ?? DEFAULT_FUNCTION) };
}

/** Whether every corner of `range` (its sheet prefix aside) lies on Excel's grid; one past it would be drawn across billions of cells. */
const cornersOnGrid = (range: string): boolean => (range.split("!").pop() ?? "").split(":").every(isOnExcelGrid);

/** Where a pivot is placed: its source and its anchor cell, or why they cannot be read. */
function placementOf(raw: Record<string, unknown>): Pick<PivotTable, "source" | "at" | "anchor"> | string {
  const source = typeof raw["source"] === "string" ? raw["source"].trim() : "";
  if (parseRangeBounds(source) === null || !cornersOnGrid(source)) return '"source" must be a range such as "Data!A1:E200"';
  const at = typeof raw["at"] === "string" ? raw["at"].trim().toUpperCase() : "";
  const anchor = at.includes(":") ? null : parseSingleCellRef(at);
  if (anchor === null || anchor.row < 0 || !cornersOnGrid(at)) return '"at" must be one cell on this sheet, such as "H2"';
  return { source, at: `${indexToColumn(anchor.col)}${anchor.row + 1}`, anchor };
}

/** Why `raw` is no pivot, or the pivot it is. */
function pivotOf(raw: unknown): PivotTable | string {
  if (!isRecord(raw)) return "it is not an object";
  const placement = placementOf(raw);
  if (typeof placement === "string") return placement;
  const rows = fieldNames(raw["rows"]);
  const columns = fieldNames(raw["columns"]);
  if (rows === null || rows.length === 0) return '"rows" must list at least one field name';
  if (columns === null) return '"columns" must be a list of field names';
  const values = valuesOf(raw["values"]);
  if (typeof values === "string") return values;
  const filters = readPivotFilters(raw["filters"], [...rows, ...columns]);
  return typeof filters === "string" ? filters : { ...placement, rows, columns, ...values, filters };
}

/** The pivots `raw` holds, and a sentence for each entry left out (`pivot 2: …`). */
export function readPivotTables(raw: unknown): PivotReading {
  if (raw === undefined || raw === null) return { pivots: [], problems: [] };
  if (!Array.isArray(raw)) return { pivots: [], problems: ['"pivots" must be a list'] };
  const read = raw.map(pivotOf);
  return {
    pivots: read.filter((pivot): pivot is PivotTable => typeof pivot !== "string"),
    problems: read.flatMap((pivot, index) => (typeof pivot === "string" ? [`pivot ${index + 1}: ${pivot}`] : [])),
  };
}
