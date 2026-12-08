// Generated workbooks whose FILTER formulas read tall ranges past the sheet (`FILTER(A1:B4000,A1:A4000>0)`):
// arrays one to three columns wide, include expressions whose blank row keeps nothing (`>0`, `="x"`,
// ISNUMBER), keeps everything (`<1`, ISBLANK) or is an error or text (`1/A1:A4000`, `B1:B4000&""`),
// heights that differ, if_empty, readers of the spilled answer, and FILTERs reading their own column.

import { pick, type Random } from "./seededRandom.ts";
import { between, place, type GeneratedCell, type GeneratedSheet } from "./gridReadGenerator.ts";

/** The height of the tall ranges, short enough that reading them whole stays quick. */
export const TALL_ROWS = 4000;
/** Rows and columns that put every tall range inside the sheet, so it is read whole. */
export const PADDED_TALL_ROWS = TALL_ROWS + 100;
export const PADDED_FILTER_COLUMNS = 12;
/** Where the FILTERs stand: columns E and I, beside the data in A–C. */
export const FILTER_COLUMNS = [4, 8];
const MAX_ROWS = 7;
const CELLS: GeneratedCell[] = [1, 2, -3, 0, 0.5, "x", "y", "", null, null, true, { v: "=1/0" }, { v: "=NA()" }, { v: "=ROW()" }, { v: '=""' }, { v: "=A1+1" }];
const INCLUDES: ((last: number) => string)[] = [
  (last) => `A1:A${last}>0`,
  (last) => `B1:B${last}="x"`,
  (last) => `ISNUMBER(C1:C${last})`,
  (last) => `(A1:A${last}>0)*(B1:B${last}<>"")`,
  (last) => `--(C1:C${last}=1)`,
  (last) => `A1:A${last}<1`,
  (last) => `ISBLANK(B1:B${last})`,
  (last) => `1/A1:A${last}`,
  (last) => `B1:B${last}&""`,
  (last) => `E1:E${last}>0`,
];
const ARRAYS = ["A", "AB", "ABC", "B", "C"];
const SHORT_SHARE = 0.1;
const IF_EMPTY_SHARE = 0.3;
const READER_SHARE = 0.5;
const READER_COLUMN = 11;
const READERS = ["=SUM(E1#)", "=ROWS(I1#)", "=E2", `=COUNT(E1:E${TALL_ROWS})`];

/** A tall range over the columns named by their letters, A to C. */
const tall = (columns: string, last: number): string => `${columns.at(0)}1:${columns.at(-1)}${last}`;

function filterFormula(random: Random): string {
  const includeLast = random() < SHORT_SHARE ? TALL_ROWS - 1 : TALL_ROWS;
  const ifEmpty = random() < IF_EMPTY_SHARE ? `,"none"` : "";
  return `=FILTER(${tall(pick(random, ARRAYS), TALL_ROWS)},${pick(random, INCLUDES)(includeLast)}${ifEmpty})`;
}

/** One sheet: columns A–C of generated cells over a few rows, FILTERs in E1 and I1, and readers of them. */
export function filterRowLocalWorkbook(random: Random): GeneratedSheet[] {
  const rows = between(random, 1, MAX_ROWS);
  const data: GeneratedCell[][] = Array.from({ length: rows }, () => Array.from({ length: 3 }, () => pick(random, CELLS)));
  FILTER_COLUMNS.forEach((column) => place(data, 0, column, { v: filterFormula(random) }));
  if (random() < READER_SHARE) place(data, between(random, 0, rows - 1), READER_COLUMN, { v: pick(random, READERS) });
  return [{ name: "Sheet1", data }];
}
