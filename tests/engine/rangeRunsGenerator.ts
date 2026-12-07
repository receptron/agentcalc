// Generated workbooks whose formulas read a range cell by cell, its blank cells kept: the lookups,
// CONCAT and TEXTJOIN, the criteria functions, the table readers (TAKE, CHOOSECOLS, ROWS) and an
// expression over a range, over ranges that sometimes stay inside the sheet's data and sometimes reach
// past it, where the places past the sheet are filled in one step rather than read one by one.
// `paddedWorkbook` (gridReadGenerator.ts) writes the same sheets out with blank cells far enough that
// every range lies inside them: the two must answer alike.

import { pick, type Random } from "./seededRandom.ts";
import { between, dataSheet, place, range, type GeneratedSheet } from "./gridReadGenerator.ts";

/** Ranges and formulas stay left of this column and above this row, inside the padded sheet. */
const MAX_FORMULA_ROW = 11;
const MAX_FORMULA_COLUMN = 10;
const MAX_FORMULAS = 4;
const FORMULA_SHARE = 0.15;
const LAST_LINE_ROW = 10;
const LAST_LINE_COLUMN = 7;
const A_CODE = 65;
const LOOKUP_VALUES = ["1", "2", "3", '"a"', '"k"', '""', '"a*"', "0", "TRUE", "A1", "Sheet2!B2", "J11", "-1"];
const CRITERIA = ['"a"', '""', '"<>"', '">1"', "0", "A1", '"*"'];
const DELIMITERS = ['","', '""', '{",",""}', "A1", '{"-";"+"}'];
const IGNORING = ["TRUE", "FALSE", "0"];

const letter = (index: number): string => String.fromCodePoint(A_CODE + index);

/** One column or one row of a sheet, inside A1:H10. */
function line(random: Random): string {
  const prefix = pick(random, ["", "Sheet2!"]);
  const [first, last] = [between(random, 1, LAST_LINE_ROW), between(random, 1, LAST_LINE_ROW)].toSorted((x, y) => x - y);
  const [left, right] = [between(random, 0, LAST_LINE_COLUMN), between(random, 0, LAST_LINE_COLUMN)].toSorted((x, y) => x - y);
  return random() < 0.5 ? `${prefix}${letter(left)}${first}:${letter(left)}${last}` : `${prefix}${letter(left)}${first}:${letter(right)}${first}`;
}

const value = (random: Random): string => pick(random, LOOKUP_VALUES);

function lookupCall(random: Random): string {
  const shapes = [
    () => `=MATCH(${value(random)},${line(random)},${pick(random, ["0", "1", "-1"])})`,
    () => `=XMATCH(${value(random)},${line(random)},${pick(random, ["0", "-1", "1", "2"])},${pick(random, ["1", "-1"])})`,
    () => `=XLOOKUP(${value(random)},${line(random)},${line(random)},"none")`,
    () => `=VLOOKUP(${value(random)},${range(random)},${between(random, 1, 3)},${pick(random, ["FALSE", "TRUE"])})`,
    () => `=HLOOKUP(${value(random)},${range(random)},${between(random, 1, 3)},${pick(random, ["FALSE", "TRUE"])})`,
    () => `=LOOKUP(${value(random)},${line(random)})`,
    () => `=INDEX(${range(random)},${between(random, 0, 3)},${between(random, 0, 3)})`,
  ];
  return pick(random, shapes)();
}

function textCall(random: Random): string {
  const shapes = [
    () => `=CONCAT(${range(random)})`,
    () => `=CONCAT(${range(random)},"|",${range(random)})`,
    () => `=TEXTJOIN(${pick(random, DELIMITERS)},${pick(random, IGNORING)},${range(random)})`,
    () => `=TEXTJOIN(${pick(random, DELIMITERS)},${pick(random, IGNORING)},${range(random)},${range(random)})`,
  ];
  return pick(random, shapes)();
}

function readerCall(random: Random): string {
  const shapes = [
    () => `=COUNTIF(${range(random)},${pick(random, CRITERIA)})`,
    () => `=COUNTBLANK(${range(random)})`,
    () => `=SUMIF(${range(random)},${pick(random, CRITERIA)},${range(random)})`,
    () => `=SUM(TAKE(${range(random)},${between(random, 1, 3)}))`,
    () => `=COUNTA(CHOOSECOLS(${range(random)},1))`,
    () => `=ROWS(${range(random)})*COLUMNS(${range(random)})`,
    () => `=SUM(${range(random)}*2)`,
    () => `=SUM(--(${range(random)}="a"))`,
    () => `=${range(random)}`,
    () => `=TRANSPOSE(${range(random)})`,
  ];
  return pick(random, shapes)();
}

/** Two sheets of values, labels and formulas, and a few formulas on Sheet1 reading ranges of both, some
 *  standing inside a range they read; the places of those formulas, row and column. */
export function rangeRunsWorkbook(random: Random): { sheets: GeneratedSheet[]; places: [number, number][] } {
  const sheets = [dataSheet(random, "Sheet1", FORMULA_SHARE), dataSheet(random, "Sheet2", FORMULA_SHARE)];
  const first = sheets[0]?.data ?? [];
  const places = Array.from({ length: between(random, 1, MAX_FORMULAS) }, (): [number, number] => {
    const [row, col] = [between(random, 0, MAX_FORMULA_ROW), between(random, 0, MAX_FORMULA_COLUMN)];
    place(first, row, col, { v: pick(random, [lookupCall, textCall, readerCall])(random) });
    return [row, col];
  });
  return { sheets, places };
}
