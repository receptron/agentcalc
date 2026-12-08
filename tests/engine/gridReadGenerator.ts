// Generated workbooks whose formulas read ranges through the table readers — the database functions,
// TRANSPOSE, SORT, the matrix functions, AND / OR / XOR, SUMPRODUCT and the pairing sums — over ranges that sometimes stay inside the
// sheet's data and sometimes reach past it, where the range is read sparsely. `paddedWorkbook` writes
// the same sheets out with blank cells far enough that every range lies inside them, which takes the
// dense read: the two must answer alike.

import { pick, type Random } from "./seededRandom.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

export type GeneratedCell = string | number | boolean | null | { v: string };
export interface GeneratedSheet {
  name: string;
  data: GeneratedCell[][];
}

const LABELS = ["k", "v", "w", "", 1];
const VALUES: GeneratedCell[] = [1, 2, 3, -1, 0, 2.5, 9, "a", "b", "k", "v", "", ">1", "<3", "a*", true, false, null, null, null];
const FORMULAS = ["=1/0", "=NA()", "=A1", "=B2*2", '=""', "=A2>1", "=Sheet1!B2>0", "=SEQUENCE(2,2)", "=ROW()"];
const SHEET_PREFIXES = ["", "Sheet2!"];
const FIELDS = ['"k"', '"v"', '"k"', '"v"', '"w"', "1", "2", "3", "9", "", "A1", '"zz"', "-1", "1/0"];
const DATABASE_NAMES = ["DSUM", "DAVERAGE", "DCOUNT", "DCOUNTA", "DGET", "DMAX", "DMIN", "DPRODUCT", "DSTDEV", "DSTDEVP", "DVAR", "DVARP"];
/** Ranges reach this far, past the generated data. */
const MAX_RANGE_ROW = 10;
const MAX_RANGE_COLUMN = 8;
const MAX_DATA_ROWS = 6;
const MAX_DATA_COLUMNS = 6;
/** How crowded a generated workbook is: the share of data cells holding a formula, how many table
 *  formulas Sheet1 holds at most, and the share of those that are database functions. */
export interface WorkbookShape {
  formulaShare: number;
  formulaCells: number;
  databaseShare: number;
}
export const PLAIN_SHAPE: WorkbookShape = { formulaShare: 0.15, formulaCells: 3, databaseShare: 0.5 };
/** Many formulas, most of them database functions reading ranges that hold them: computed criteria
 *  that calculate their own formula. */
export const CROWDED_SHAPE: WorkbookShape = { formulaShare: 0.5, formulaCells: 6, databaseShare: 0.8 };
/** A column near the sheet's right edge, where a turned table goes past it. */
const NEAR_EDGE_COLUMN = 16_380;
const EDGE_SHARE = 0.1;
const LABELLED_SHARE = 0.7;

const A_CODE = 65;
const columnLetter = (index: number): string => String.fromCodePoint(A_CODE + index);

export const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

/** A range on Sheet1 or Sheet2 with corners in A1:H10, sometimes written bottom-right first. */
export function range(random: Random, prefix = pick(random, SHEET_PREFIXES)): string {
  const [top, bottom] = [between(random, 1, MAX_RANGE_ROW), between(random, 1, MAX_RANGE_ROW)].toSorted((a, b) => a - b);
  const [left, right] = [between(random, 0, MAX_RANGE_COLUMN - 1), between(random, 0, MAX_RANGE_COLUMN - 1)].toSorted((a, b) => a - b);
  const corners = [`${columnLetter(left ?? 0)}${top}`, `${columnLetter(right ?? 0)}${bottom}`];
  return `${prefix}${(random() < 0.1 ? corners.toReversed() : corners).join(":")}`;
}

/** A table whose first row is its sheet's label row, as a database or criteria range usually is. */
function labelledRange(random: Random): string {
  const prefix = pick(random, SHEET_PREFIXES);
  return `${prefix}A1:${columnLetter(between(random, 0, MAX_RANGE_COLUMN - 1))}${between(random, 2, MAX_RANGE_ROW)}`;
}

const corner = (cell: string): [number, number] => [Number(cell.slice(1)), cell.codePointAt(0) ?? A_CODE];

/** A range of `text`'s shape (or turned, for an array paired by size alone) with another top-left corner. */
function sameShapeRange(random: Random, text: string, turned = false): string {
  const [first = "A1", last = "A1"] = text.replace(/^Sheet2!/, "").split(":");
  const [[top, left], [bottom, right]] = [corner(first), corner(last)];
  const [height, width] = [Math.abs(bottom - top), Math.abs(right - left)];
  const [rows, columns] = turned ? [width, height] : [height, width];
  // Kept inside the padded sheet, so the padded read is dense.
  const [newTop, newLeft] = [between(random, 1, Math.max(1, MAX_RANGE_ROW - rows)), between(random, 0, Math.max(0, MAX_RANGE_COLUMN - 1 - columns))];
  return `${pick(random, SHEET_PREFIXES)}${columnLetter(newLeft)}${newTop}:${columnLetter(newLeft + columns)}${newTop + rows}`;
}

const PAIR_NAMES = ["SUMX2MY2", "SUMX2PY2", "SUMXMY2"];

function productCall(random: Random): string {
  const first = range(random);
  const shapes = [
    () => `=SUMPRODUCT(${first},${sameShapeRange(random, first)})`,
    () => `=SUMPRODUCT(${first})`,
    () => `=SUMPRODUCT(${first},${sameShapeRange(random, first)},${sameShapeRange(random, first)})`,
    () => `=SUMPRODUCT(${first},${range(random)})`,
    () => `=SUMPRODUCT(${first},${pick(random, [first, sameShapeRange(random, first)])}*2)`,
    () => `=SUMPRODUCT(${first},${pick(random, ["SEQUENCE(2,2)", "{1,2;3,4}", "5"])})`,
    () => `=${pick(random, PAIR_NAMES)}(${first},${sameShapeRange(random, first, random() < 0.3)})`,
    () => `=${pick(random, PAIR_NAMES)}(${first},${pick(random, [range(random), "{1,2,3}", "SEQUENCE(2,2)"])})`,
  ];
  return pick(random, shapes)();
}

const tableRange = (random: Random): string => (random() < LABELLED_SHARE ? labelledRange(random) : range(random));

function databaseCall(random: Random): string {
  return `=${pick(random, DATABASE_NAMES)}(${tableRange(random)},${pick(random, FIELDS)},${tableRange(random)})`;
}

function tableCall(random: Random): string {
  const shapes = [
    () => `=TRANSPOSE(${range(random)})`,
    () => `=SORT(${range(random)})`,
    () => `=SORT(${range(random)},${between(random, 0, 3)},${pick(random, ["1", "-1", "2"])})`,
    () => `=SORT(${range(random)},1,1,TRUE)`,
    () => `=SUM(TRANSPOSE(${range(random)}))`,
    () => `=MMULT(${range(random)},${range(random)})`,
    () => `=${pick(random, ["MINVERSE", "MDETERM"])}(${range(random)})`,
    () => `=${pick(random, ["AND", "OR", "XOR"])}(${range(random)})`,
    () => `=${pick(random, ["AND", "OR"])}(${range(random)},TRUE)`,
  ];
  return pick(random, shapes)();
}

function dataCell(random: Random, row: number, formulaShare: number): GeneratedCell {
  if (row === 0) return pick(random, LABELS);
  return random() < formulaShare ? { v: pick(random, FORMULAS) } : pick(random, VALUES);
}

export function dataSheet(random: Random, name: string, formulaShare: number): GeneratedSheet {
  const rows = between(random, 1, MAX_DATA_ROWS);
  const data = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: between(random, 0, MAX_DATA_COLUMNS) }, () => dataCell(random, row, formulaShare)),
  );
  return { name, data };
}

/** Writes `cell` at a place, lengthening the rows up to it with blanks left unwritten (null). */
export function place(data: GeneratedCell[][], row: number, col: number, cell: GeneratedCell): void {
  while (data.length <= row) data.push([]);
  const cells = data[row] ?? [];
  while (cells.length < col) cells.push(null);
  cells[col] = cell;
}

/** Two sheets of values, labels and formulas, and a few formulas on Sheet1 reading ranges of both,
 *  standing inside the ranges as often as beside them, so that some read their own cell. */
export function gridReadWorkbook(random: Random, shape: WorkbookShape = PLAIN_SHAPE): GeneratedSheet[] {
  const sheets = [dataSheet(random, "Sheet1", shape.formulaShare), dataSheet(random, "Sheet2", shape.formulaShare)];
  const first = sheets[0]?.data ?? [];
  Array.from({ length: between(random, 1, shape.formulaCells) }).forEach(() => {
    const row = between(random, 0, MAX_RANGE_ROW + 1);
    // A turned table near the right edge may not fit.
    if (random() < EDGE_SHARE) return place(first, row, NEAR_EDGE_COLUMN, { v: `=TRANSPOSE(${range(random)})` });
    const formula = random() < shape.databaseShare ? databaseCall(random) : pick(random, [tableCall, productCall])(random);
    place(first, row, between(random, 0, MAX_RANGE_COLUMN + 2), { v: formula });
  });
  return sheets;
}

/** The sheets with every row written out to `columns` cells and `rows` rows, the new cells blank (null). */
export function paddedWorkbook(sheets: GeneratedSheet[], rows = MAX_RANGE_ROW + 2, columns = MAX_RANGE_COLUMN + 3): GeneratedSheet[] {
  return sheets.map(({ name, data }) => {
    const padded = data.map((cells) => [...cells]);
    while (padded.length < rows) padded.push([]);
    padded.forEach((cells) => {
      while (cells.length < columns) cells.push(null);
    });
    return { name, data: padded };
  });
}

/** What the first sheet answers in one column, row by row. */
export const columnAnswers = (sheets: GeneratedSheet[], column: number) =>
  (new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets))[0]?.data ?? []).map((row) => row[column]);

/** The places of the formulas on the first sheet that read a range: row, column. */
export function formulaPlaces(sheets: GeneratedSheet[]): [number, number][] {
  const data = sheets[0]?.data ?? [];
  return data.flatMap((cells, row) =>
    cells.flatMap((cell, col): [number, number][] =>
      typeof cell === "object" &&
      cell !== null &&
      /^=(D[A-Z]+|TRANSPOSE|SORT|SUM|SUMPRODUCT|SUMX2MY2|SUMX2PY2|SUMXMY2|MMULT|MINVERSE|MDETERM|AND|OR|XOR)\(/.test(cell.v)
        ? [[row, col]]
        : [],
    ),
  );
}
