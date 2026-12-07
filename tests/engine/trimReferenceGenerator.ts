// Generated sheets and trim-range references over them, each with the rectangle it trims to worked out from the
// generated cells alone: a formula reading the trim reference must answer as the same formula reading that
// rectangle written out.

import { pick, type Random } from "./seededRandom.ts";

export const SHEET_ROWS = 12;
export const SHEET_COLUMNS = 8;
// The formula's own cell, outside every generated range: whole rows stop at SHEET_ROWS, whole columns at H.
export const FORMULA_CELL = "P20";
const GRID_ROWS = 1_048_576;
const GRID_COLUMNS = 16_384;
const FILL_CHANCE = 0.2;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

type Written = string | number;
/** What a filled cell holds: a number, a text, or a formula, which is never blank whatever it answers. */
const FILLINGS: readonly Written[] = [1, 2.5, -3, "x", '=""', "=1+1", "=SEQUENCE(2)"];
/** Formulas that sum, measure and count a reference. */
export const SIZE_READERS: readonly ((reference: string) => string)[] = [
  (reference) => `=SUM(${reference})`,
  (reference) => `=ROWS(${reference})`,
  (reference) => `=COLUMNS(${reference})`,
  (reference) => `=COUNTA(${reference})`,
];
const READERS: readonly ((reference: string) => string)[] = [
  ...SIZE_READERS,
  (reference) => `=COUNTBLANK(${reference})`,
  (reference) => `=ROWS(${reference})&"x"&COLUMNS(${reference})`,
  (reference) => `=INDEX(${reference},1,1)`,
];

/** Where the dots stand: before the `:` (leading), after it (trailing), or both. */
const DOTS: readonly (readonly [boolean, boolean])[] = [
  [true, false],
  [false, true],
  [true, true],
];
const RANGE_KINDS: readonly ("cell" | "column" | "row")[] = ["cell", "cell", "column", "row"];

/** A rectangle, rows 1-based and columns 0-based, inclusive. */
interface Rectangle {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface TrimCase {
  sheet: Record<string, Written>;
  /** The formula reading the trim reference, and the same formula reading its rectangle written out, or `#REF!`
   *  for a range holding nothing. */
  trimmed: string;
  explicit: string;
}

const letter = (col: number): string => LETTERS[col] ?? "A";
const between = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_, at) => first + at);

/** A sheet of randomly filled cells in its first SHEET_ROWS rows and SHEET_COLUMNS columns. A SEQUENCE spills down. */
function generatedSheet(random: Random): Record<string, Written> {
  const sheet: Record<string, Written> = {};
  between(1, SHEET_ROWS).forEach((row) =>
    between(0, SHEET_COLUMNS - 1).forEach((col) => {
      if (random() < FILL_CHANCE) sheet[`${letter(col)}${row}`] = pick(random, FILLINGS);
    }),
  );
  return sheet;
}

interface Place {
  row: number;
  col: number;
}

/** The cells the sheet holds something in, a SEQUENCE's spilled cell included. */
function filledCells(sheet: Record<string, Written>): Place[] {
  return Object.entries(sheet).flatMap(([address, value]) => {
    const place = { row: Number(address.slice(1)), col: LETTERS.indexOf(address.charAt(0)) };
    const spills = value === "=SEQUENCE(2)" && sheet[`${letter(place.col)}${place.row + 1}`] === undefined;
    return spills ? [place, { ...place, row: place.row + 1 }] : [place];
  });
}

/** A written range: two cells, two columns or two rows, with the rectangle it covers. */
function generatedRange(random: Random): { ends: [string, string]; rectangle: Rectangle } {
  const two = (most: number): [number, number] => {
    const [one, other] = [Math.floor(random() * most), Math.floor(random() * most)];
    return one <= other ? [one, other] : [other, one];
  };
  const [above, below] = two(SHEET_ROWS);
  const [top, bottom] = [above + 1, below + 1];
  const [left, right] = two(SHEET_COLUMNS);
  const kind = pick(random, RANGE_KINDS);
  if (kind === "column") return { ends: [letter(left), letter(right)], rectangle: { top: 1, bottom: GRID_ROWS, left, right } };
  if (kind === "row") return { ends: [`${top}`, `${bottom}`], rectangle: { top, bottom, left: 0, right: GRID_COLUMNS - 1 } };
  return { ends: [`${letter(left)}${top}`, `${letter(right)}${bottom}`], rectangle: { top, bottom, left, right } };
}

/** The rectangle trimmed at the edges asked, from the filled cells; null when none lies inside it. */
function expectedTrim(rectangle: Rectangle, filled: readonly Place[], leading: boolean, trailing: boolean): Rectangle | null {
  const held = filled.filter(({ row, col }) => row >= rectangle.top && row <= rectangle.bottom && col >= rectangle.left && col <= rectangle.right);
  if (held.length === 0) return null;
  const [rows, cols] = [held.map(({ row }) => row), held.map(({ col }) => col)];
  return {
    top: leading ? Math.min(...rows) : rectangle.top,
    left: leading ? Math.min(...cols) : rectangle.left,
    bottom: trailing ? Math.max(...rows) : rectangle.bottom,
    right: trailing ? Math.max(...cols) : rectangle.right,
  };
}

const written = ({ top, bottom, left, right }: Rectangle): string => `${columnName(left)}${top}:${columnName(right)}${bottom}`;

/** A 0-based column's letters, past Z too (`XFD`). */
function columnName(col: number): string {
  const letters: string[] = [];
  const state = { rest: col + 1 };
  while (state.rest > 0) {
    const digit = (state.rest - 1) % LETTERS.length;
    letters.unshift(letter(digit));
    state.rest = Math.floor((state.rest - 1) / LETTERS.length);
  }
  return letters.join("");
}

/** A generated sheet, a trim reference over it read by a generated formula, and that formula over its rectangle. */
export function generatedTrimCase(random: Random): TrimCase {
  const sheet = generatedSheet(random);
  const { ends, rectangle } = generatedRange(random);
  const [leading, trailing] = pick(random, DOTS);
  const reference = `${ends[0]}${leading ? "." : ""}:${trailing ? "." : ""}${ends[1]}`;
  const reader = pick(random, READERS);
  const trim = expectedTrim(rectangle, filledCells(sheet), leading, trailing);
  return { sheet, trimmed: reader(reference), explicit: reader(trim === null ? "#REF!" : written(trim)) };
}
