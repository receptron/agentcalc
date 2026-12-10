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
import { DATE_GROUPS, isDateGroup, isShowValuesAs, SHOW_VALUES_AS, type DateGroup, type ShowValuesAs } from "./pivotOptions";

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
  /** Each row and column field's date group, in the order of `rows` and `columns`; absent when none is grouped. */
  rowGroups?: (DateGroup | null)[];
  columnGroups?: (DateGroup | null)[];
  /** Each value field's Show Values As, in the order of `values`; absent when every one shows its value. */
  showAs?: (ShowValuesAs | null)[];
}

export interface PivotReading {
  pivots: PivotTable[];
  problems: string[];
}

const isPivotFunction = (name: string): name is PivotFunction => PIVOT_FUNCTIONS.some((each) => each === name);

const GROUP_PROBLEM = `a "group" must be one of ${DATE_GROUPS.join(", ")}`;

/** An axis field: its name and the date group it is shown by, or null; undefined when it cannot be read. */
function axisField(raw: unknown): { name: string; group: DateGroup | null } | undefined {
  if (typeof raw === "string") return raw.trim() === "" ? undefined : { name: raw.trim(), group: null };
  if (!isRecord(raw) || typeof raw["field"] !== "string" || raw["field"].trim() === "") return undefined;
  const group = raw["group"] ?? null;
  return group === null || isDateGroup(group) ? { name: raw["field"].trim(), group } : undefined;
}

interface AxisFields {
  names: string[];
  groups: (DateGroup | null)[];
}

const hasUnknownGroup = (raw: unknown): boolean => isRecord(raw) && raw["group"] !== undefined && raw["group"] !== null && !isDateGroup(raw["group"]);

/** A list of axis fields; null when it is not one (every entry a name or `{field, group}`); why, for an unknown group. */
function axisFields(raw: unknown): AxisFields | string | null {
  if (raw === undefined) return { names: [], groups: [] };
  if (!Array.isArray(raw)) return null;
  if (raw.some(hasUnknownGroup)) return GROUP_PROBLEM;
  const fields = raw.map(axisField).filter((field) => field !== undefined);
  return fields.length === raw.length ? { names: fields.map((field) => field.name), groups: fields.map((field) => field.group) } : null;
}

const isGrouped = (groups: readonly (DateGroup | null)[]): boolean => groups.some((group) => group !== null);

/** A value field's Show Values As as written: none, a known one, or one that is not. */
type WrittenShowAs = ShowValuesAs | null | "unknown";

interface ValueField {
  field: string;
  aggregation: PivotFunction | null;
  showAs: WrittenShowAs;
}

const showAsOf = (raw: Record<string, unknown>): WrittenShowAs => {
  const written = raw["showAs"] ?? null;
  return written === null || isShowValuesAs(written) ? written : "unknown";
};

/** A value field `{field, function, showAs}` (a bare name takes SUM); null when it cannot be read. */
function valueField(raw: unknown): ValueField | null {
  if (typeof raw === "string") return raw.trim() === "" ? null : { field: raw.trim(), aggregation: DEFAULT_FUNCTION, showAs: null };
  if (!isRecord(raw) || typeof raw["field"] !== "string" || raw["field"].trim() === "") return null;
  const written = raw["function"] ?? DEFAULT_FUNCTION;
  const name = typeof written === "string" ? written.trim().toUpperCase() : "";
  return { field: raw["field"].trim(), aggregation: isPivotFunction(name) ? name : null, showAs: showAsOf(raw) };
}

/** Each field's Show Values As as a pivot keeps them: absent when none is given. */
function showAsKept(fields: readonly ValueField[]): Pick<PivotTable, "showAs"> {
  const shown = fields.map((field) => (field.showAs === "unknown" ? null : field.showAs));
  return shown.some((each) => each !== null) ? { showAs: shown } : {};
}

/** Why the value fields cannot be read, or their names, their functions and how they are shown. */
function valuesOf(raw: unknown): Pick<PivotTable, "values" | "functions" | "showAs"> | string {
  const read = Array.isArray(raw) ? raw.map(valueField) : [];
  const fields = read.filter((field) => field !== null);
  if (read.length === 0) return '"values" must list at least one field';
  if (fields.length < read.length) return '"values" holds an entry that is no {"field", "function"}';
  if (fields.some((field) => field.aggregation === null)) return `a value function must be one of ${PIVOT_FUNCTIONS.join(", ")}`;
  if (fields.some((field) => field.showAs === "unknown")) return `a value's "showAs" must be one of ${SHOW_VALUES_AS.join(", ")}`;
  return { values: fields.map((field) => field.field), functions: fields.map((field) => field.aggregation ?? DEFAULT_FUNCTION), ...showAsKept(fields) };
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
  const rows = axisFields(raw["rows"]);
  const columns = axisFields(raw["columns"]);
  if (typeof rows === "string" || typeof columns === "string") return GROUP_PROBLEM;
  if (rows === null || rows.names.length === 0) return '"rows" must list at least one field name';
  if (columns === null) return '"columns" must be a list of field names';
  const values = valuesOf(raw["values"]);
  if (typeof values === "string") return values;
  const filters = readPivotFilters(raw["filters"], [...rows.names, ...columns.names]);
  if (typeof filters === "string") return filters;
  const groups = { ...(isGrouped(rows.groups) ? { rowGroups: rows.groups } : {}), ...(isGrouped(columns.groups) ? { columnGroups: columns.groups } : {}) };
  return { ...placement, rows: rows.names, columns: columns.names, ...values, filters, ...groups };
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
