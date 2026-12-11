// Generated workbooks of running totals and first-occurrence counts: formulas that read a range
// growing by one row per row (`SUM(B$1:B7)`, `COUNTIF(A$1:A7,A7)`, `MATCH(A7,A$1:A7,0)`), next to reads
// of one range again and again. Sheet S holds values, formulas and its own running formulas; sheet R
// holds reading formulas nothing reads, many repeated, so a read made once and a read made many times
// can be told apart (keptRangeReads.ts, secondUseIndex.ts).

import { pick, type Random } from "./seededRandom.ts";
import { between } from "./gridReadGenerator.ts";

type RunningCell = string | number | boolean | null;
export interface RunningSheet {
  name: string;
  data: RunningCell[][];
}

// Stored texts and numbers mostly, so that many ranges hold no blank and are indexed (valueOnlyRange).
const KEYS: RunningCell[] = ["a", "A", "b", "ｶ", "カ", "7", 7, 2.5, 0, "x*", "a", "b", 7];
const AMOUNTS: RunningCell[] = [1, 2, -3, 0.1, 0.2, 1e15, "4", "5%", "t", 2, 1];
/** Cells that make a range unindexable or change as it is calculated: blanks, logicals, errors, tables that spill. */
const RARE: RunningCell[] = ["", " ", null, true, false, "=1/0", '=""', "=SEQUENCE(2)", "=SEQUENCE(1,2)", "=C1", "=A1"];
const RARE_SHARE = 0.1;
/** Readers of one row's range, `#` its column of keys and `$` its column of amounts, both from row 1 to the row; `@` the row's key. */
const RUNNING = [
  "SUM($)",
  "AVERAGE($)",
  "MAX($)",
  "MIN($)",
  "COUNT($)",
  "COUNTA(#)",
  "COUNTBLANK(#)",
  "PRODUCT($)",
  "SUMPRODUCT($)",
  "COUNTIF(#,@)",
  'COUNTIF(#,"a")',
  'COUNTIF($,">1")',
  "SUMIF(#,@,$)",
  "SUMIFS($,#,@)",
  'COUNTIFS(#,@,$,">0")',
  "AVERAGEIF(#,@,$)",
  "MATCH(@,#,0)",
  "XMATCH(@,#)",
  "XLOOKUP(@,#,$)",
  'XLOOKUP(@,#,$,"none",0,-1)',
  "IFERROR(MATCH(@,#,0),0)",
  "INDEX($,ROWS(#))",
  'TEXTJOIN(",",TRUE,#)',
];
const MAX_ROWS = 9;
const FORMULA_SHARE = 0.2;
const RUNNING_SHARE = 0.4;
const MAX_READERS = 10;
/** Blank rows below each formula of R: more than any table answered here holds. */
const SPILL_ROOM = 3;

/** One reader over rows 1 to `row` of columns A (keys) and B (amounts) of the sheet `prefix` names, keyed by that row's A. */
function runningFormula(random: Random, row: number, prefix: string): string {
  const filled: Record<string, string> = { "#": `${prefix}$A$1:A${row}`, $: `${prefix}B$1:B${row}`, "@": `${prefix}A${row}` };
  return pick(random, RUNNING).replaceAll(/[#$@]/g, (mark) => filled[mark] ?? mark);
}

const keyCell = (random: Random): RunningCell => (random() < RARE_SHARE ? pick(random, RARE) : pick(random, KEYS));
const amountCell = (random: Random): RunningCell => {
  if (random() < RARE_SHARE) return pick(random, RARE);
  return random() < FORMULA_SHARE ? pick(random, ["=B1+1", "=ROW()", "=A1"]) : pick(random, AMOUNTS);
};

/** Sheet S: keys and amounts, and in column C a running formula on most rows (some reading column C above, a loop when it reaches its own row). */
function dataSheet(random: Random, rows: number): RunningSheet {
  const runningCell = (row: number): RunningCell => {
    if (random() >= RUNNING_SHARE) return null;
    return `=${runningFormula(random, row, "").replaceAll(`B$1:B${row}`, random() < FORMULA_SHARE ? `C$1:C${Math.max(row - 1, 1)}` : `B$1:B${row}`)}`;
  };
  return { name: "S", data: Array.from({ length: rows }, (_, index) => [keyCell(random), amountCell(random), runningCell(index + 1)]) };
}

/** Sheet R: readers of sheet S's running ranges, a few repeated many times, each with blank rows below. */
function readerSheet(random: Random, rows: number): RunningSheet {
  const formulas = Array.from({ length: between(random, 1, MAX_READERS) }, () => `=${runningFormula(random, between(random, 1, rows), "S!")}`);
  const placed = Array.from({ length: between(random, 1, MAX_READERS * 2) }, () => pick(random, formulas));
  return { name: "R", data: placed.flatMap((formula) => Array.from({ length: SPILL_ROOM + 1 }, (_, row) => [row === 0 ? formula : null])) };
}

/** Sheets S and R, R first or last: read first, it opens S before S is walked. */
export function runningRangeWorkbook(random: Random): RunningSheet[] {
  const rows = between(random, 1, MAX_ROWS);
  const sheets = [dataSheet(random, rows), readerSheet(random, rows)];
  return random() < 1 / 2 ? sheets : sheets.toReversed();
}
