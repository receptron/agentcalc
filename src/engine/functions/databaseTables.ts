/**
 * A database function's database and criteria ranges as tables. A range reaching past the sheet is
 * read sparsely (sparseCells.ts): every row past the sheet is blank, so the database keeps its rows
 * inside the sheet and counts its blank records below them, and the criteria keeps its rows inside the
 * sheet and one blank row standing for those past it. Pure.
 */
import type { SparseGrid } from "../sparseCells";
import { rowCountOf, rowsOfSparse } from "../sparseRows";
import type { CellValue } from "../types";
import { matchingRecords, type DatabaseRecord, type RecordTest } from "./database-math";

/** A database: its labels, its records read, and how many blank records follow them. */
export interface DatabaseTable {
  labels: CellValue[];
  records: DatabaseRecord[];
  blankRecords: number;
}

/** A database read whole: every record is listed. */
export function denseDatabase(grid: CellValue[][]): DatabaseTable {
  const [labels = [], ...records] = grid;
  return { labels, records, blankRecords: 0 };
}

/** A database read sparsely: its labels as wide as the range (a field may be named by its column
 *  number), its records inside the sheet, and the blank records past it counted. */
export function sparseDatabase(cells: SparseGrid): DatabaseTable {
  const [labelRow = [], ...records] = rowsOfSparse(cells);
  const labels = Array.from({ length: cells.columns }, (_, column) => labelRow[column] ?? "");
  return { labels, records, blankRecords: Math.max(rowCountOf(cells) - 1 - records.length, 0) };
}

/** A criteria range read sparsely: its rows inside the sheet (its label row always), and one blank
 *  row when any row lies past them, which lets every record through as each blank row does. */
export function sparseCriteria(cells: SparseGrid): CellValue[][] {
  const rows = rowsOfSparse(cells);
  const kept = rows.length === 0 ? [[]] : rows;
  return kept.length < rowCountOf(cells) ? [...kept, []] : kept;
}

/** The database's records listed one by one, its blank records included. */
export const everyRecord = ({ records, blankRecords }: DatabaseTable): DatabaseRecord[] => [
  ...records,
  ...Array.from({ length: blankRecords }, (): DatabaseRecord => []),
];

/** How many of the database's blank records meet the criteria: all or none, when no test depends on
 *  the record's place (a computed criteria does; its caller lists the records then). */
export const blankRecordsMeeting = ({ blankRecords }: DatabaseTable, alternatives: RecordTest[][]): number =>
  blankRecords > 0 && matchingRecords([[]], alternatives).length > 0 ? blankRecords : 0;
