// Generated workbooks of rowLocalGenerator.ts whose SUMPRODUCT formulas also stand inside the ranges
// they read, so that some read their own cell (a circular reference), and whose ranges hold formulas
// that read those SUMPRODUCTs or answer tables: loops through a cell, through another sheet and through a
// spilled table, formulas calculated by the read itself, and tables that spill past the sheet's end.

import { pick, type Random } from "./seededRandom.ts";
import { between, place, type GeneratedSheet } from "./gridReadGenerator.ts";
import { FORMULA_COLUMN, rowLocalWorkbook } from "./rowLocalGenerator.ts";

/** The columns the ranges of rowLocalGenerator.ts span. */
const RANGE_COLUMNS = 4;
const RANGE_ROWS = 9;
const MOVED_SHARE = 0.5;
const COPIED_SHARE = 0.3;
const READERS = ["=H1+1", "=H2", "=Sheet1!H3*2", "=SUM(H1:H6)", "=IFERROR(H1,0)", "=Sheet2!A1"];
const TABLES = ["=SEQUENCE(MOD(N(H1),3)+1)", "=IF(N(H2)>0,SEQUENCE(4),1)", "=SEQUENCE(2,1,N(H1))", "=SEQUENCE(30)"];
const MAX_READERS = 3;

/** The SUMPRODUCT formulas of Sheet1's formula column, each moved (or copied) into a range column. */
function placeInsideRanges(random: Random, first: GeneratedSheet["data"]): void {
  first.forEach((cells) => {
    const cell = cells[FORMULA_COLUMN];
    if (typeof cell !== "object" || cell === null) return;
    const inside = { row: between(random, 0, RANGE_ROWS - 1), col: between(random, 0, RANGE_COLUMNS - 1) };
    if (random() < MOVED_SHARE) cells[FORMULA_COLUMN] = null;
    if (random() < MOVED_SHARE + COPIED_SHARE) place(first, inside.row, inside.col, cell);
  });
}

/** A few formulas in the range columns of either sheet that read the formula column or answer a table. */
function placeReaders(random: Random, sheets: GeneratedSheet[]): void {
  Array.from({ length: between(random, 0, MAX_READERS) }).forEach(() => {
    const data = pick(random, sheets).data;
    const formulas = pick(random, [READERS, TABLES]);
    place(data, between(random, 0, RANGE_ROWS - 1), between(random, 0, RANGE_COLUMNS - 1), { v: pick(random, formulas) });
  });
}

/** Two sheets as rowLocalGenerator.ts writes them, the SUMPRODUCTs moved into their ranges, and readers. */
export function loopingRowLocalWorkbook(random: Random): GeneratedSheet[] {
  const sheets = rowLocalWorkbook(random);
  const first = sheets[0]?.data ?? [];
  placeInsideRanges(random, first);
  placeReaders(random, sheets);
  return sheets;
}
