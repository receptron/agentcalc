// Generated ranges whose ends may stand in brackets: a reference in one or more pairs (Excel reads it as the
// reference itself), or an end the brackets must stay on (a call, a value, a reference naming a sheet, a
// reference with an operator inside). Each formula comes with the same formula written without the brackets
// Excel drops, or null when it keeps some.

import { pick, type Random } from "./seededRandom.ts";

interface BracketedEnd {
  text: string;
  /** The end as Excel reads it once droppable brackets are gone; null when brackets stay. */
  plain: string | null;
}

export interface GeneratedBracketedRange {
  formula: string;
  /** The formula with the dropped brackets left out; null when an end keeps its brackets. */
  plain: string | null;
}

const GRID_ROWS = 4;
const COLUMN_LETTERS = "ABC";
const SPACES = ["", "", " "];
const MOST_PAIRS = 3;
const BRACKETED_SHARE = 0.7;

const cell = (random: Random): string => `${pick(random, [...COLUMN_LETTERS])}${1 + Math.floor(random() * GRID_ROWS)}`;

const references: readonly ((random: Random) => string)[] = [cell, cell, (random) => `${cell(random)}:${cell(random)}`, (random) => `$${cell(random)}`];

/** `text` in one to `MOST_PAIRS` bracket pairs, spaces perhaps just inside each. */
function inBrackets(text: string, random: Random): string {
  const pairs = 1 + Math.floor(random() * MOST_PAIRS);
  return Array.from({ length: pairs }).reduce((inner: string) => `(${pick(random, SPACES)}${inner}${pick(random, SPACES)})`, text);
}

const keptEnds: readonly ((random: Random) => string)[] = [
  (random) => `(${cell(random)}+0)`,
  (random) => `(Sheet2!${cell(random)})`,
  (random) => `IF(TRUE,(${cell(random)}))`,
  (random) => `INDEX((${cell(random)}),1,1)`,
  () => "(5)",
  () => "(x)",
];

/** One end: a reference written plainly or bracketed, or one of the ends whose brackets stay. */
function bracketedEnd(random: Random): BracketedEnd {
  if (random() >= BRACKETED_SHARE) {
    const kept = pick(random, keptEnds)(random);
    return { text: kept, plain: null };
  }
  const reference = pick(random, references)(random);
  return { text: random() < BRACKETED_SHARE ? inBrackets(reference, random) : reference, plain: reference };
}

const PLACES: readonly ((range: string) => string)[] = [
  (range) => `SUM(${range})`,
  (range) => `ROWS(${range})`,
  (range) => `COLUMNS(${range})`,
  (range) => `COUNTA(${range})`,
  (range) => range,
  (range) => `-${range}`,
  (range) => `SUM(${range})*2`,
  (range) => `"z"&ROWS(${range})`,
];

/** A generated formula (no `=`) holding one range or range chain over generated ends. */
export function generatedBracketedRange(random: Random): GeneratedBracketedRange {
  const ends = Array.from({ length: random() < BRACKETED_SHARE ? 2 : 3 }, () => bracketedEnd(random));
  const place = pick(random, PLACES);
  const plainEnds = ends.map(({ plain }) => plain);
  const plain = plainEnds.every((end) => end !== null) ? place(plainEnds.join(":")) : null;
  return { formula: place(ends.map(({ text }) => text).join(":")), plain };
}
