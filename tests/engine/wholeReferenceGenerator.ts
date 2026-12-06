// Workbooks of two data sheets, "P" and "Q", of different heights and widths, and formulas pairing
// whole references to them, each with the same formula written out to a given bound.

import type { SheetData } from "../../src/engine/index.ts";
import type { SpreadsheetCell } from "../../src/engine/types.ts";
import { pick, type Random } from "./seededRandom.ts";

const MOST_ROWS = 6;
const COLUMNS = ["A", "B", "C"];
const VALUES = [1, 2, 5, -3, 0, 0.5, "a", "", null, true];
const SHARE_BY_ROWS = 0.25;
const SHARE_TWO_WIDE = 0.3;

export interface PairedSheets {
  sheets: SheetData[];
  heights: Record<string, number>;
  widths: Record<string, number>;
}

const dataRow = (random: Random): SpreadsheetCell[] =>
  Array.from({ length: 1 + Math.floor(random() * COLUMNS.length) }, (): SpreadsheetCell => ({ v: pick(random, VALUES) }));

function dataSheet(random: Random, name: string): SheetData {
  return { name, data: Array.from({ length: 1 + Math.floor(random() * MOST_ROWS) }, () => dataRow(random)) };
}

/** Sheets P and Q, each with its data height and longest row. */
export function pairedSheets(random: Random): PairedSheets {
  const sheets = [dataSheet(random, "P"), dataSheet(random, "Q")];
  const heights = Object.fromEntries(sheets.map(({ name, data }) => [name, data.length]));
  const widths = Object.fromEntries(sheets.map(({ name, data }) => [name, Math.max(...data.map((row) => row.length))]));
  return { sheets, heights, widths };
}

/** How one side of a pair is written: whole, and to a bound. */
interface Side {
  sheet: string;
  whole: string;
  writtenTo: (bound: number) => string;
}

function columnSide(random: Random, wide: boolean): Side {
  const sheet = pick(random, ["P", "Q"]);
  const start = Math.floor(random() * (wide ? COLUMNS.length - 1 : COLUMNS.length));
  const [first, last] = [COLUMNS[start], COLUMNS[wide ? start + 1 : start]];
  return { sheet, whole: `${sheet}!${first}:${last}`, writtenTo: (rows) => `${sheet}!${first}1:${last}${rows}` };
}

function rowSide(random: Random): Side {
  const sheet = pick(random, ["P", "Q"]);
  const row = 1 + Math.floor(random() * 2);
  return { sheet, whole: `${sheet}!${row}:${row}`, writtenTo: (columns) => `${sheet}!A${row}:${COLUMNS[columns - 1]}${row}` };
}

/** Calls pairing two references cell for cell; `sparse` ones read a full column at once. */
export const PAIRINGS: { call: (x: string, y: string) => string; sparse: boolean }[] = [
  { call: (x, y) => `SUMPRODUCT(${x},${y})`, sparse: true },
  { call: (x, y) => `SUMX2MY2(${x},${y})`, sparse: true },
  { call: (x, y) => `SUMX2PY2(${x},${y})`, sparse: true },
  { call: (x, y) => `SUMXMY2(${x},${y})`, sparse: true },
  { call: (x, y) => `SUMIFS(${x},${y},">0")`, sparse: true },
  { call: (x, y) => `COUNTIFS(${x},">0",${y},"<>a")`, sparse: true },
  { call: (x, y) => `AVERAGEIFS(${x},${y},">0")`, sparse: true },
  { call: (x, y) => `SUMIF(${x},">0",${y})`, sparse: true },
  { call: (x, y) => `CORREL(${x},${y})`, sparse: false },
  { call: (x, y) => `COVARIANCE.S(${x},${y})`, sparse: false },
  { call: (x, y) => `SLOPE(${x},${y})`, sparse: false },
  { call: (x, y) => `SUM(${x}*${y})`, sparse: false },
  { call: (x, y) => `XLOOKUP(2,${x},${y})`, sparse: false },
  { call: (x, y) => `SUM(FILTER(${x},${y}>0))`, sparse: false },
];

export interface PairedFormula {
  whole: string;
  /** The sheets its whole references name. */
  sheets: string[];
  writtenTo: (bound: number) => string;
  byRows: boolean;
  sparse: boolean;
}

/** A pairing of two whole columns (one or two wide) or two whole rows on P and Q. */
export function pairedFormula(random: Random): PairedFormula {
  const pairing = pick(random, PAIRINGS);
  const byRows = random() < SHARE_BY_ROWS;
  const wide = random() < SHARE_TWO_WIDE;
  const [x, y] = byRows ? [rowSide(random), rowSide(random)] : [columnSide(random, wide), columnSide(random, wide)];
  return {
    whole: `=${pairing.call(x.whole, y.whole)}`,
    sheets: [x.sheet, y.sheet],
    writtenTo: (bound) => `=${pairing.call(x.writtenTo(bound), y.writtenTo(bound))}`,
    byRows,
    sparse: pairing.sparse && !byRows,
  };
}
