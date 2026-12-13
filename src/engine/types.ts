/**
 * Spreadsheet Engine Type Definitions
 */

import type { SpreadsheetError } from "./spreadsheet-errors";
import type { ErrorPosition } from "./errorPositions";
import type { SparklineCell } from "./sparklineCells";
import type { SpillArea } from "./spillAreas";
import type { BlankElement } from "./blankElementClass";
import type { PivotTable } from "./pivotSpec";
import type { DataTable } from "./dataTables";

/** A value as it is STORED in a cell and serialized to the workbook JSON. A
 *  formula error is never stored — it only exists as a computed result. */
export type StoredCellValue = number | string | boolean;

/** A value as the engine COMPUTES it: a stored value, a formula error, or an array's blank element, which
 *  only the readers that ask for one see (blankElement.ts). */
export type CellValue = StoredCellValue | SpreadsheetError | BlankElement;

/** A table a formula answers, rows of cells, spilled from the formula's cell (see cellArray.ts). */
export type CellArray = CellValue[][];

/** What a formula or a function answers: one value, or a table of them. */
export type FormulaValue = CellValue | CellArray;

/** A cell as written: its value or formula, and an optional Excel format code. */
export interface SpreadsheetCell {
  /** A number, text or logical value; text starting with `=` is a formula. */
  v: StoredCellValue;
  /** An Excel number format code such as `$#,##0.00`. The calculated sheet may answer the cell as its formatted text; the `skipFormatting` option ({@link SheetCalculateOptions}) keeps values. */
  f?: string;
}

/** Rows `first` to `last`, 0-based, both included. */
export interface RowSpan {
  /** The first row, 0-based. */
  first: number;
  /** The last row, 0-based, included. */
  last: number;
}

/** A cell as a sheet is written to the engine: a cell, a cell holding no value (a format alone, or nothing), its plain
 *  value, or null for a blank. normalizeData keeps each as it is, and the engine reads them all. */
export type SourceCell =
  | SpreadsheetCell
  | {
      /** No value. */
      v?: null;
      /** A format code kept for a value written later. */
      f?: string;
    }
  | StoredCellValue
  | null;

/** How a sheet hides a row: not at all, by hand (or its layout), or through its filter. */
export type RowHiding = "shown" | "hidden" | "filtered";

/** A sheet as given to the engine: its name, its cells, and the tables, names and other objects it holds. */
export interface SheetData {
  /** The sheet's name, as formulas refer to it (`Data!A1`). */
  name: string;
  /** The cells, row by row from A1. Every row up to the last must be present (`[]` for a blank row); a row may be shorter than others, its missing cells blank. */
  data: SourceCell[][];
  /** The Excel tables this sheet holds (tables.ts), which structured references such as `Sales[Amount]` name. */
  tables?: TableSpec[];
  /** The rows the sheet hides, which SUBTOTAL 101–111 and AGGREGATE's odd options leave out (hiddenRows.ts). */
  hiddenRows?: readonly RowSpan[];
  /** The rows the sheet's filter hides, which every SUBTOTAL and AGGREGATE's odd options leave out (filteredRows.ts). */
  filteredRows?: readonly RowSpan[];
  /** The names this sheet defines (definedNames.ts): workbook names every sheet sees, and its own sheet-scoped ones. */
  names?: DefinedNameSpec[];
  /** The pivot tables drawn on the sheet, each placed at its anchor before calculating (pivotAnchors.ts). */
  pivots?: PivotTable[];
  /** The workbook's iterative-calculation setting, when this sheet holds it (iterationSettings.ts). */
  iterativeCalculation?: unknown;
  /** Array formulas entered with Ctrl+Shift+Enter, each the A1 range its top-left cell's answer fills (arrayFormulaRanges.ts). */
  arrayFormulas?: readonly string[];
  /** The data tables drawn on the sheet, their results filled in before calculating (dataTableFill.ts). */
  dataTables?: DataTable[];
  /** The workbook's own date order: when set, it reads ambiguous dates in place of the calculation's `preferDDMMYYYY`. */
  preferDDMMYYYY?: boolean;
  /** The workbook's own month-first order: formula date text read as en-US Excel reads it, not the engine's default. */
  monthFirstDates?: boolean;
}

/** A sheet as the engine answers it: each cell's value, the formulas it calculated and the problems it met. */
export interface CalculatedSheet {
  /** The sheet's name. */
  name: string;
  /** The calculated cells, row by row. A cell with a format code may be answered as its formatted text; the `skipFormatting` option ({@link SheetCalculateOptions}) keeps values. */
  data: CellValue[][];
  /** Each formula cell, with its formula and its answer. */
  formulas: FormulaInfo[];
  /** The formulas whose error the engine reports, such as a division by zero, a circular reference or a formula it cannot read. */
  errors: CalculationError[];
  /** The circular references the calculation met, each loop's cells; only when there is one. */
  circularLoops?: CircularCell[][];
  /** How the circular references were iterated, when iterative calculation is on and the calculation met one. */
  iteration?: IterationOutcome;
  /** The cells whose value is an error, read before display formatting; only on a formatted sheet. */
  errorPositions?: ErrorPosition[];
  /** The cells SPARKLINE draws a chart in; only on a formatted sheet with one. */
  sparklines?: SparklineCell[];
  /** The tables formulas spilled, each with its anchor; only when one spilled. */
  spills?: SpillArea[];
}

/** A cell of a circular reference, on the sheet named. */
export interface CircularCell {
  /** The sheet's name. */
  sheet: string;
  /** The row, 0-based. */
  row: number;
  /** The column, 0-based. */
  col: number;
}

/** A cell a formula record points at, rows and columns 0-based. */
export interface CellRef {
  /** The row, 0-based. */
  row: number;
  /** The column, 0-based. */
  col: number;
  /** The sheet's name, when the record names one. */
  sheet?: string;
  /** Which parts were written with `$`, when known. */
  absolute?: {
    /** Whether the row was written with `$`. */
    row: boolean;
    /** Whether the column was written with `$`. */
    col: boolean;
  };
}

/** One formula cell of a calculated sheet. */
export interface FormulaInfo {
  /** Where the formula is. */
  cell: CellRef;
  /** The formula, `=` included. */
  formula: string;
  /** Always empty: the engine follows references as it reads them and does not record them. */
  dependencies: CellRef[];
  /** The formula's answer, before any format code is applied. */
  result: CellValue;
}

/** A formula whose answer is an error the engine reports. */
export interface CalculationError {
  /** Where the formula is. */
  cell: CellRef;
  /** The formula. */
  formula: string;
  /** What went wrong: in words where the engine can say, otherwise the error code, such as `#ERROR!`. */
  error: string;
  /** The kind of problem. */
  type: "circular" | "invalid_ref" | "div_zero" | "syntax" | "unknown";
}

/** Per-calculation settings that change how cell CONTENT is read, as opposed
 *  to how the engine runs. Passed down explicitly so the engine stays pure —
 *  no ambient locale, no import-time state. */
export interface CalculateOptions {
  /** Read an ambiguous `A/B/YYYY` date as day-first. Only affects dates whose
   *  two leading numbers are both 12 or under; anything else decides itself.
   *  See engine/date-locale.ts for how a locale maps onto this. */
  preferDDMMYYYY?: boolean;
  /** Read formula date text with a numeric month as en-US Excel does (month first), not as the default. */
  monthFirstDates?: boolean;
}

export interface EngineOptions extends CalculateOptions {
  maxIterations?: number; // For circular reference detection
  enableCrossSheetRefs?: boolean; // Default: true
  strictMode?: boolean; // Throw on errors vs. return 0
}

/** One table a sheet stores: its header row is the first row of `range`, its totals row the last when `totalsRow`. */
export interface TableSpec {
  /** The table's name, as structured references use it (`Sales[Amount]`). */
  name: string;
  /** Its A1 range, header row included. */
  range: string;
  /** Whether its last row is a totals row. */
  totalsRow?: boolean;
}

/** One name a sheet stores: `{ name: "TaxRate", refersTo: "=Inputs!$B$1" }`. */
export interface DefinedNameSpec {
  /** The name, as formulas use it. */
  name: string;
  /** What it stands for, written as a formula: a reference, a constant or an expression. */
  refersTo: string;
  /** "workbook" (the default): every sheet's formulas see it by its name, unless the sheet has its own name of the same name; "sheet": the sheet holding it sees it by its name, and other sheets as `Sheet!Name`. */
  scope?: "workbook" | "sheet";
  /** A note, as Excel's Name Manager keeps one. */
  comment?: string;
}

/** Whether the loops settled within the maximum change, and how many passes were run. */
export interface IterationOutcome {
  /** Whether the loops settled within the maximum change. */
  converged: boolean;
  /** The passes run. */
  iterations: number;
}
