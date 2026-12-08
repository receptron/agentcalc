// Generated workbooks whose formulas read the same ranges again and again, the reads a calculation
// keeps (keptRangeReads.ts): sheets of values and formulas — tables that spill, formulas answering
// "" or an error, loops, reads of the other sheet — and a sheet R of reading formulas nothing reads,
// many of them over the same range, whole columns and ranges past the data included.

import { pick, type Random } from "./seededRandom.ts";
import { between } from "./gridReadGenerator.ts";

type KeptReadCell = string | number | boolean | null | { v: string | number | null };
export interface KeptReadSheet {
  name: string;
  data: KeptReadCell[][];
}

const VALUES: KeptReadCell[] = [1, 2, 3, -1, 0, 2.5, "a", "b", "", "  ", "7", true, false, null, null, { v: "5%" }, { v: 4 }, { v: null }];
const FORMULAS = [
  "=1/0",
  '=""',
  "=A1*2",
  "=B2+1",
  "=SEQUENCE(2)",
  "=SEQUENCE(1,2)",
  "=SORT(A1:A3)",
  "=A1:A2",
  "=SUM(A:A)",
  "=COUNT(C1:C6)",
  '=IF(A1>1,"",A1)',
  "=Two!A1",
  "=Data!B1",
  "=C3",
  "=ROW()",
];
const RANGES = ["A:A", "B:C", "A1:B6", "C2:C9", "A1:A1048576", "D:D", "A1:C3"];
const SHEETS = ["Data!", "Two!", ""];
const READERS = [
  "SUM(#)",
  "COUNT(#)",
  "COUNTA(#)",
  "COUNTBLANK(#)",
  "AVERAGE(#)",
  "MAX(#)",
  "MIN(#)",
  "PRODUCT(#)",
  "SUMPRODUCT(#)",
  "SUMPRODUCT(#,#)",
  'SUMIF(#,">1")',
  'COUNTIF(#,"")',
  'COUNTIF(#,"a")',
  'SUMIFS(#,#,">0")',
  'TEXTJOIN(",",FALSE,#)',
  "CONCAT(#)",
  "MATCH(2,#,0)",
  "INDEX(#,2)",
  "ROWS(#)-COUNTBLANK(#)",
  "AND(#)",
  "MEDIAN(#)",
  "SUMSQ(#)",
  "SUM(#)+COUNT(#)",
];
const MAX_ROWS = 7;
const MAX_COLUMNS = 4;
const FORMULA_SHARE = 0.3;
const READER_SHARE = 0.1;
const MAX_READERS = 12;
const ONE_RANGE_SHARE = 0.7;
const READERS_FIRST_SHARE = 0.5;
/** Blank rows below each formula of R: more than any range read here holds. */
const SPILL_ROOM = 12;

/** One reading formula, its ranges on the sheet `prefix` names; most read one range, written in each place. */
function readerFormula(random: Random, prefix = pick(random, SHEETS)): string {
  const shared = `${prefix}${pick(random, RANGES)}`;
  const oneRange = random() < ONE_RANGE_SHARE;
  return `=${pick(random, READERS).replaceAll("#", () => (oneRange ? shared : `${prefix}${pick(random, RANGES)}`))}`;
}

function dataCell(random: Random): KeptReadCell {
  if (random() < READER_SHARE) return readerFormula(random);
  return random() < FORMULA_SHARE ? pick(random, FORMULAS) : pick(random, VALUES);
}

const dataSheet = (random: Random, name: string): KeptReadSheet => ({
  name,
  data: Array.from({ length: between(random, 1, MAX_ROWS) }, () => Array.from({ length: between(random, 1, MAX_COLUMNS) }, () => dataCell(random))),
});

/** Sheet R: reading formulas, a few repeated many times over, each in column A with blank rows below it
 *  so a table it answers spills without meeting the next. */
function readerSheet(random: Random): KeptReadSheet {
  const formulas = Array.from({ length: between(random, 1, MAX_READERS) }, () => readerFormula(random, pick(random, ["Data!", "Two!"])));
  const placed = Array.from({ length: between(random, 1, MAX_READERS) }, () => pick(random, formulas));
  return { name: "R", data: placed.flatMap((formula) => Array.from({ length: SPILL_ROOM + 1 }, (_, row) => [row === 0 ? formula : null])) };
}

/** Data, Two and R, with R first or last: read first, it opens the other sheets before they are walked. */
export function keptReadWorkbook(random: Random): KeptReadSheet[] {
  const sheets = [dataSheet(random, "Data"), dataSheet(random, "Two")];
  const readers = readerSheet(random);
  return random() < READERS_FIRST_SHARE ? [readers, ...sheets] : [...sheets, readers];
}
