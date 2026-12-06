// Generated workbooks whose lookups and COUNTIF-family criteria read ranges holding formulas: keys
// that are values, formulas answering texts, numbers, "" and errors, volatile ones (RAND, NOW),
// references made at run time (OFFSET, INDIRECT), keys that read the lookups back (a loop), and
// tables that may spill into the range, some calculated early and undone because they read a cell
// still being calculated.

import { pick, type Random } from "./seededRandom.ts";
import type { SheetData, SpreadsheetCell } from "../../src/engine/types.ts";

export const KEY_ROWS = 6;
const LOOKUP_COLUMNS = ["C", "D", "E"];
const BLANK_SHARE = 0.08;

/** How a range is written at each place it is read: the same text everywhere, or a text of its own
 *  at every place, so no read can be kept for another. */
export type RangeSpelling = (columns: [string, string], sheet: string, place: number) => string;

export const sameSpelling: RangeSpelling = ([first, last], sheet) => `${sheet}${first}$1:${last}$${KEY_ROWS}`;

const ABSOLUTE_MARKS = ["", "$"];

/** A text of its own per place, up to 32 places: the four `$` marks and whether the sheet is named
 *  spell the place's number. */
export const ownSpelling: RangeSpelling = ([first, last], sheet, place) => {
  const mark = (bit: number): string => ABSOLUTE_MARKS[(place >> bit) & 1] ?? "";
  const named = sheet === "" ? "S!" : `'${sheet.slice(0, -1)}'!`;
  const prefix = (place >> 4) & 1 ? named : sheet;
  return `${prefix}${mark(0)}${first}${mark(1)}1:${mark(2)}${last}${mark(3)}${KEY_ROWS}`;
};

const formula = (text: string): SpreadsheetCell => ({ v: text });

const keyFormula = (random: Random, row: number): string =>
  pick(random, [
    () => `="k"&MOD(ROW(),3)`,
    () => `=""`,
    () => "=TRUE",
    () => "=1/0",
    () => `=IF(RAND()<2,"k1","k2")`,
    () => `=IF(RAND()<0.5,"k1","k2")`,
    () => `=IF(NOW()>0,"k2","x")`,
    () => `=OFFSET(B${row},0,0)`,
    () => `=INDIRECT("B"&ROW())`,
    () => `=${pick(random, LOOKUP_COLUMNS)}${1 + Math.floor(random() * KEY_ROWS)}`,
    () => `=T!A${row}`,
    () => `=SEQUENCE(2,1,${pick(random, ["1", `B${row}`, `C${row}`])})`,
    () => `=SEQUENCE(1+0*${pick(random, LOOKUP_COLUMNS)}1)`,
    () => `=SEQUENCE(1,2,${pick(random, ["1", `C${row}`])})`,
  ])();

const keyCell = (random: Random, row: number): SpreadsheetCell => {
  if (random() < BLANK_SHARE) return null;
  return pick(random, [() => pick(random, ["k1", "K1", "k2", 1, "1", 2]), () => formula(keyFormula(random, row))])();
};

const amountCell = (random: Random, row: number): SpreadsheetCell => {
  if (random() < BLANK_SHARE) return null;
  return pick(random, [() => row * 3, () => formula("=ROW()*2"), () => formula("=IF(RAND()<0.5,1,2)"), () => formula(`=A${row}`)])();
};

const LOOKUP_KEYS = ['"k1"', '"K1"', "1", "2", '"1"', '""', '"k*"', "TRUE", '"=k2"', "A1", "A3", "B2"];

type Lookup = (key: string, keys: string, amounts: string, table: string) => string;

const LOOKUPS: readonly Lookup[] = [
  (key, _keys, _amounts, table) => `=VLOOKUP(${key},${table},2,FALSE)`,
  (key, keys, amounts) => `=XLOOKUP(${key},${keys},${amounts},"none")`,
  (key, keys, amounts) => `=XLOOKUP(${key},${keys},${amounts},,0,-1)`,
  (key, keys) => `=MATCH(${key},${keys},0)`,
  (key, keys) => `=COUNTIF(${keys},${key})`,
  (key, keys, amounts) => `=SUMIFS(${amounts},${keys},${key})`,
  (key, keys, amounts) => `=AVERAGEIF(${keys},${key},${amounts})`,
  (key, keys, amounts) => `=COUNTIFS(${keys},${key},${amounts},">0")`,
  (key, _keys, amounts) => `=COUNTIF(${amounts},${key})`,
  (key, _keys, amounts) => `=MATCH(${key},${amounts},0)`,
  (key, keys, amounts) => `=XLOOKUP(${key},${amounts},${keys})`,
];

const lookupCell = (random: Random, spell: RangeSpelling, place: number): SpreadsheetCell => {
  const sheet = pick(random, ["", "", "T!"]);
  const at = (columns: [string, string]): string => spell(columns, sheet, place);
  return formula(pick(random, LOOKUPS)(pick(random, LOOKUP_KEYS), at(["A", "A"]), at(["B", "B"]), at(["A", "B"])));
};

/** One workbook: sheet S with keys, amounts and lookups, and sheet T with keys and amounts its
 *  lookups also read. The same `random` draws give the same workbook under either spelling. */
export function formulaRangeWorkbook(random: Random, spell: RangeSpelling): SheetData[] {
  const rows = Array.from({ length: KEY_ROWS }, (_, index) => index + 1);
  const keysAndAmounts = rows.map((row) => [keyCell(random, row), amountCell(random, row)]);
  const lookups = rows.map((row) => LOOKUP_COLUMNS.map((_, column) => lookupCell(random, spell, (row - 1) * LOOKUP_COLUMNS.length + column)));
  const other = rows.map((row) => [pick(random, ["k1", "k2", 1, formula(`="k"&ROW()`), formula("=S!A1")]), amountCell(random, row)]);
  return [
    { name: "S", data: keysAndAmounts.map((pair, index) => [...pair, ...(lookups[index] ?? [])]) },
    { name: "T", data: other },
  ];
}
