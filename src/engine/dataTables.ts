/**
 * A sheet's `dataTables` as written by the tool, laid out as Excel's What-If Analysis > Data Table dialog
 * takes them: `range` is the block selected (the formulas and the values to substitute included), with a
 * row input cell, a column input cell, or both. An entry that cannot be read is left out and named, so a
 * workbook is never refused for one. Also each table's geometry: which values go into which input cell,
 * and which formula cell each result reads. Pure.
 */

import { isRecord } from "./guards";
import { parseRangeBounds, parseSingleCellRef } from "./formulaRefs";
import type { CellCoordinates } from "./cellCoordinates";
import { indexToColumn } from "./parser";
import { isAreaOnExcelGrid, isOnExcelGrid } from "./excelGrid";

/** How large a table may be: result cells in one table, and substitutions (each a calculation of the table's sheet) in one workbook. */
export const DATA_TABLE_LIMITS = { results: 1024, substitutions: 256 } as const;

/** A block of cells, zero-based, corners included. */
export interface TableBlock {
  /** The first row, 0-based. */
  top: number;
  /** The first column, 0-based. */
  left: number;
  /** The last row, 0-based, included. */
  bottom: number;
  /** The last column, 0-based, included. */
  right: number;
}

/** A what-if data table (Excel's Data → What-If Analysis → Data Table): its block, and the input cells its row and column values are written into. */
export interface DataTable {
  /** The block as written, its `$` dropped and upper-cased: `C2:D5`. */
  range: string;
  /** The same block as positions. */
  block: TableBlock;
  /** The cell the first row's values are written into, or null. */
  rowInput: CellCoordinates | null;
  /** The cell the first column's values are written into, or null. */
  columnInput: CellCoordinates | null;
}

export interface DataTableReading {
  tables: DataTable[];
  problems: string[];
}

/** A1 address of a zero-based cell. */
export const cellAddress = ({ row, col }: CellCoordinates): string => `${indexToColumn(col)}${row + 1}`;

/** The results' block: the table without its first row and column. */
export const resultBlock = (block: TableBlock): TableBlock => ({ ...block, top: block.top + 1, left: block.left + 1 });

const blockSize = (block: TableBlock): number => (block.bottom - block.top + 1) * (block.right - block.left + 1);

/** A block in A1 form, `D3:E5`, or `D3` for one cell. */
export function blockText(block: TableBlock): string {
  const [first, last] = [cellAddress({ row: block.top, col: block.left }), cellAddress({ row: block.bottom, col: block.right })];
  return first === last ? first : `${first}:${last}`;
}

const isInside = (cell: CellCoordinates, block: TableBlock): boolean =>
  cell.row >= block.top && cell.row <= block.bottom && cell.col >= block.left && cell.col <= block.right;

/** The block `raw` names, or why it does not name one a table can be. */
function blockOf(raw: unknown): TableBlock | string {
  const written = typeof raw === "string" ? raw.trim() : "";
  const bounds = written.includes("!") ? null : parseRangeBounds(written);
  if (bounds === null || !isAreaOnExcelGrid(bounds)) return '"range" must be a block on this sheet, such as "C2:D5"';
  const block = {
    top: Math.min(bounds.startRow, bounds.endRow) - 1,
    bottom: Math.max(bounds.startRow, bounds.endRow) - 1,
    left: Math.min(bounds.startCol, bounds.endCol),
    right: Math.max(bounds.startCol, bounds.endCol),
  };
  if (block.bottom === block.top || block.right === block.left) return '"range" must span at least two rows and two columns';
  const results = blockSize(resultBlock(block));
  return results > DATA_TABLE_LIMITS.results ? `"range" holds ${results} results; a table holds at most ${DATA_TABLE_LIMITS.results}` : block;
}

/** The input cell `raw` names: null when not given, or why it is not one cell on this sheet. */
function inputOf(raw: unknown, key: string): CellCoordinates | null | string {
  if (raw === undefined || raw === null) return null;
  const written = typeof raw === "string" ? raw.trim().replace(/\$/g, "").toUpperCase() : "";
  const cell = written.includes(":") || !isOnExcelGrid(written) ? null : parseSingleCellRef(written);
  return cell === null ? `"${key}" must be one cell on this sheet, such as "B3"` : cell;
}

/** Why the input cells cannot serve `block`, or null. */
function inputsProblem(rowInput: CellCoordinates | null, columnInput: CellCoordinates | null, block: TableBlock): string | null {
  if (rowInput === null && columnInput === null) return 'give "rowInput", "columnInput" or both';
  if (rowInput !== null && columnInput !== null && cellAddress(rowInput) === cellAddress(columnInput))
    return '"rowInput" and "columnInput" must be different cells';
  const inside = [rowInput, columnInput].find((cell) => cell !== null && isInside(cell, block));
  return inside ? `the input cell ${cellAddress(inside)} lies inside the table` : null;
}

/** Why `raw` is no data table, or the table it is. */
function tableOf(raw: unknown): DataTable | string {
  if (!isRecord(raw)) return "it is not an object";
  const block = blockOf(raw["range"]);
  if (typeof block === "string") return block;
  const rowInput = inputOf(raw["rowInput"], "rowInput");
  const columnInput = inputOf(raw["columnInput"], "columnInput");
  if (typeof rowInput === "string") return rowInput;
  if (typeof columnInput === "string") return columnInput;
  const problem = inputsProblem(rowInput, columnInput, block);
  return problem ?? { range: blockText(block), block, rowInput, columnInput };
}

/** The data tables `raw` holds, and a sentence for each entry left out (`data table 2: …`). */
export function readDataTables(raw: unknown): DataTableReading {
  if (raw === undefined || raw === null) return { tables: [], problems: [] };
  if (!Array.isArray(raw)) return { tables: [], problems: ['"dataTables" must be a list'] };
  const read = raw.map(tableOf);
  return {
    tables: read.filter((table): table is DataTable => typeof table !== "string"),
    problems: read.flatMap((table, index) => (typeof table === "string" ? [`data table ${index + 1}: ${table}`] : [])),
  };
}

/** One value written before a calculation: the input cell, and the table's cell whose value goes there. */
interface TableInput {
  cell: CellCoordinates;
  from: CellCoordinates;
}

/** One result: its cell, and the formula cell whose value it takes. */
interface TableRead {
  result: CellCoordinates;
  formula: CellCoordinates;
}

/** One calculation of a table: the values written, and the results read off it. */
export interface Substitution {
  inputs: TableInput[];
  reads: TableRead[];
}

const span = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, offset) => from + offset);

/** Values down the first column into `input`; each result reads the formula at the top of its column. */
const columnSubstitutions = ({ top, left, bottom, right }: TableBlock, input: CellCoordinates): Substitution[] =>
  span(top + 1, bottom).map((row) => ({
    inputs: [{ cell: input, from: { row, col: left } }],
    reads: span(left + 1, right).map((col) => ({ result: { row, col }, formula: { row: top, col } })),
  }));

/** Values along the first row into `input`; each result reads the formula at the left of its row. */
const rowSubstitutions = ({ top, left, bottom, right }: TableBlock, input: CellCoordinates): Substitution[] =>
  span(left + 1, right).map((col) => ({
    inputs: [{ cell: input, from: { row: top, col } }],
    reads: span(top + 1, bottom).map((row) => ({ result: { row, col }, formula: { row, col: left } })),
  }));

/** Each pair of values, the first row's into `rowInput` and the first column's into `columnInput`; every result reads the corner. */
const pairSubstitutions = ({ top, left, bottom, right }: TableBlock, rowInput: CellCoordinates, columnInput: CellCoordinates): Substitution[] =>
  span(top + 1, bottom).flatMap((row) =>
    span(left + 1, right).map((col) => ({
      inputs: [
        { cell: rowInput, from: { row: top, col } },
        { cell: columnInput, from: { row, col: left } },
      ],
      reads: [{ result: { row, col }, formula: { row: top, col: left } }],
    })),
  );

/** The calculations `table` takes, in order, as Excel's data table makes them. */
export function substitutionsOf(table: DataTable): Substitution[] {
  const { block, rowInput, columnInput } = table;
  if (rowInput !== null && columnInput !== null) return pairSubstitutions(block, rowInput, columnInput);
  if (columnInput !== null) return columnSubstitutions(block, columnInput);
  return rowInput === null ? [] : rowSubstitutions(block, rowInput);
}

/** How many calculations `table` takes, without listing them. */
export function substitutionCount({ block, rowInput, columnInput }: DataTable): number {
  if (rowInput !== null && columnInput !== null) return blockSize(resultBlock(block));
  return columnInput !== null ? block.bottom - block.top : block.right - block.left;
}

/** Whether two blocks share a cell. */
export const blocksOverlap = (a: TableBlock, b: TableBlock): boolean => a.top <= b.bottom && b.top <= a.bottom && a.left <= b.right && b.left <= a.right;
