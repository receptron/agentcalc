// Sparse workbooks (two data sheets, "P" and "Q", some holding one cell far below the rest) and
// formulas whose whole references are read for the grid's size (ROWS, COLUMNS, COUNTBLANK, INDEX at a
// written position, OFFSET moved by a written step) beside ones whose cells are summed, each with the
// same formula written out to the whole grid: Excel reads `A1:A1048576` as `A:A`.

import type { SheetData } from "../../src/engine/index.ts";
import type { SourceCell, SpreadsheetCell } from "../../src/engine/types.ts";
import { pick, type Random } from "./seededRandom.ts";

const MOST_ROWS = 6;
const COLUMNS = ["A", "B", "C", "D"];
const VALUES = [1, 2, 5, -3, 0, 0.5, "a", "", null, true];
const SHARE_SPARSE = 0.4;
const FAR_ROW_FROM = 20;
const FAR_ROW_SPREAD = 300;
const FAR_VALUE = 7;
const SHARE_BY_ROWS = 0.3;
const SHARE_TWO_WIDE = 0.3;
const SHARE_TWO_PIECES = 0.3;
const POSITIONS = ["1", "2", "5", "10", "400", "2.7", "-1", "16384", "16385", "1048576", "1048577"];
const STEPS = ["1", "2", "-1", "10", "400", "2.7"];

const dataRow = (random: Random): SourceCell[] =>
  Array.from({ length: 1 + Math.floor(random() * COLUMNS.length) }, (): SourceCell => ({ v: pick(random, VALUES) }));

/** A data sheet; some hold one more cell far below the rest, so reading the grid is sparse. */
function dataSheet(random: Random, name: string): SheetData {
  const data = Array.from({ length: 1 + Math.floor(random() * MOST_ROWS) }, () => dataRow(random));
  if (random() >= SHARE_SPARSE) return { name, data };
  const farRow = FAR_ROW_FROM + Math.floor(random() * FAR_ROW_SPREAD);
  return { name, data: [...data, ...Array.from({ length: farRow - data.length - 1 }, (): SpreadsheetCell[] => []), [{ v: FAR_VALUE }]] };
}

export const sparseSheets = (random: Random): SheetData[] => [dataSheet(random, "P"), dataSheet(random, "Q")];

/** A whole reference, and the same reference written out to the whole grid. */
interface Whole {
  whole: string;
  full: string;
}

function wholeColumn(random: Random): Whole {
  const sheet = pick(random, ["P!", "Q!", ""]);
  // On the formulas' own sheet, past column A where they stand, so none reads itself.
  const firstColumn = sheet === "" ? 1 : 0;
  const start = firstColumn + Math.floor(random() * (COLUMNS.length - 1 - firstColumn));
  const [first, last] = [COLUMNS[start], COLUMNS[random() < SHARE_TWO_WIDE ? start + 1 : start]];
  return { whole: `${sheet}${first}:${last}`, full: `${sheet}${first}1:${last}1048576` };
}

function wholeRow(random: Random): Whole {
  const sheet = pick(random, ["P!", "Q!"]);
  const first = 1 + Math.floor(random() * 3);
  const last = random() < SHARE_TWO_WIDE ? first + 1 : first;
  return { whole: `${sheet}${first}:${last}`, full: `${sheet}A${first}:XFD${last}` };
}

const anyWhole = (random: Random): Whole => (random() < SHARE_BY_ROWS ? wholeRow(random) : wholeColumn(random));

/** A formula piece over one whole reference, given the text it is written with. */
type Piece = (random: Random) => (reference: string) => string;

const PIECES: Piece[] = [
  () => (reference) => `ROWS(${reference})`,
  () => (reference) => `COLUMNS(${reference})`,
  () => (reference) => `COUNTBLANK(${reference})`,
  () => (reference) => `AREAS(${reference})`,
  (random) => {
    const [row, column] = [pick(random, POSITIONS), pick(random, POSITIONS)];
    return (reference) => `INDEX(${reference},${row},${column})`;
  },
  (random) => {
    const [rows, cols] = [pick(random, STEPS), pick(random, STEPS)];
    return (reference) => `SUM(OFFSET(${reference},${rows},${cols}))`;
  },
  () => (reference) => `SUM(${reference})`,
];

const SHARE_GROUPED = 0.15;

/** The reference, sometimes in brackets that only group it, as `ROWS((A:A))` writes it. */
function maybeGrouped(random: Random, { whole, full }: Whole): Whole {
  return random() < SHARE_GROUPED ? { whole: `(${whole})`, full: `(${full})` } : { whole, full };
}

function piece(random: Random): Whole {
  const reference = maybeGrouped(random, anyWhole(random));
  const write = pick(random, PIECES)(random);
  return { whole: write(reference.whole), full: write(reference.full) };
}

/** A formula of one or two pieces, whole and written out to the whole grid. */
export function gridSizedFormula(random: Random): Whole {
  const pieces = Array.from({ length: random() < SHARE_TWO_PIECES ? 2 : 1 }, () => piece(random));
  return { whole: `=${pieces.map(({ whole }) => whole).join("+")}`, full: `=${pieces.map(({ full }) => full).join("+")}` };
}
