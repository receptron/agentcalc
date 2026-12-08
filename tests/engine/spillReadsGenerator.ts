// Generated workbooks of tables that spill and formulas that read where they spill: single cells,
// ranges, whole columns and sizes, from every side of a table, on its row and on the other sheet, and
// tables that read their own spill (a loop) or cells still being calculated, which are calculated early
// and undone. Which tables a read must calculate first is decided from where they stand (sheetSpills.ts).

import { pick, type Random } from "./seededRandom.ts";
import { between, type GeneratedCell, type GeneratedSheet } from "./gridReadGenerator.ts";

const COLUMNS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const SHEETS = ["", "", "Two!"];
const VALUES: GeneratedCell[] = [1, 2, 3, -1, 0, "a", "", true, null, null, null, null, null];
const TABLES = ["SEQUENCE(#,#)", "SEQUENCE(#)", "SEQUENCE(1,#)", "TRANSPOSE(@)", "SORT(@)", "@", "IF(@>1,@,0)", "@*2"];
const READERS = ["@", "SUM(@)", "COUNTBLANK(@)", "COUNTA(@)", "ROWS(@)", "INDEX(@,2)", "MATCH(2,@,0)", "SUM(%:%)", "COUNTA(%:%)", "ROWS(%:%)+COLUMNS(@)"];
const MAX_ROWS = 12;
const MAX_COLUMNS = 8;
const MAX_SIZE = 3;
const TABLE_SHARE = 0.12;
const READER_SHARE = 0.2;
const VALUE_SHARE = 0.35;

const cellRef = (random: Random): string => `${pick(random, COLUMNS)}${between(random, 1, MAX_ROWS)}`;

/** A reference on this sheet or the other: a cell or a small range from it. */
function referenceText(random: Random): string {
  const top = cellRef(random);
  const end = random() < 0.5 ? "" : `:${pick(random, COLUMNS)}${between(random, 1, MAX_ROWS)}`;
  return `${pick(random, SHEETS)}${top}${end}`;
}

const filled = (random: Random, template: string): string =>
  `=${template
    .replaceAll("#", () => String(between(random, 1, MAX_SIZE)))
    .replaceAll("@", () => referenceText(random))
    .replaceAll("%", () => pick(random, COLUMNS))}`;

function cell(random: Random): GeneratedCell {
  const roll = random();
  if (roll < TABLE_SHARE) return { v: filled(random, pick(random, TABLES)) };
  if (roll < TABLE_SHARE + READER_SHARE) return { v: filled(random, pick(random, READERS)) };
  return roll < TABLE_SHARE + READER_SHARE + VALUE_SHARE ? pick(random, VALUES) : null;
}

const sheetOf = (random: Random, name: string): GeneratedSheet => ({
  name,
  data: Array.from({ length: between(random, 1, MAX_ROWS) }, () => Array.from({ length: between(random, 1, MAX_COLUMNS) }, () => cell(random))),
});

/** Two sheets of tables and readers, in either order. */
export function spillReadsWorkbook(random: Random): GeneratedSheet[] {
  const sheets = [sheetOf(random, "Sheet1"), sheetOf(random, "Two")];
  return random() < 0.5 ? sheets : sheets.toReversed();
}
