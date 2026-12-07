// Generated range chains over references, each with its bounding rectangle written out independently of the
// engine: the chain's answer must be the rectangle's. Items are cells, two-cell areas, whole columns, whole rows,
// and calls answering a reference (INDEX's cell, OFFSET's area), joined by `:`.

import { pick, type Random } from "./seededRandom.ts";

const ALL_ROWS = 1_048_576;
const ALL_COLUMNS = 16_384;
const LETTERS = "ABCDEFGH";
const LAST_ROW = 10;
const LAST_COLUMN = LETTERS.length - 1;
const ANCHOR_CHANCE = 0.2;
const MOST_OFFSET_ROWS = 6;
const MOST_OFFSET_COLUMNS = 5;
const MOST_OFFSET_SIZE = 3;
const INDEX_SPAN = 8;

interface Rectangle {
  top: number;
  left: number;
  bottom: number;
  right: number;
  wholeLine: boolean;
}

type ItemKind = "cell" | "area" | "columns" | "rows" | "call";

interface Item {
  text: string;
  rectangle: Rectangle;
  kind: ItemKind;
}

/** A chain and its bounding rectangle, each written inside the same call. */
export interface GeneratedChain {
  chain: string;
  rectangle: string;
}

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
const anchor = (random: Random): string => (random() < ANCHOR_CHANCE ? "$" : "");
const letterAt = (index: number): string => LETTERS[index] ?? "A";
const columnName = (index: number): string => (index < LETTERS.length ? letterAt(index) : "XFD");

const joined = (one: Rectangle, other: Rectangle): Rectangle => ({
  top: Math.min(one.top, other.top),
  left: Math.min(one.left, other.left),
  bottom: Math.max(one.bottom, other.bottom),
  right: Math.max(one.right, other.right),
  wholeLine: one.wholeLine || other.wholeLine,
});

function cell(random: Random): Item {
  const row = between(random, 1, LAST_ROW);
  const column = between(random, 0, LAST_COLUMN);
  const text = `${anchor(random)}${letterAt(column)}${anchor(random)}${row}`;
  return { text, rectangle: { top: row, bottom: row, left: column, right: column, wholeLine: false }, kind: "cell" };
}

function area(random: Random): Item {
  const [first, last] = [cell(random), cell(random)];
  return { text: `${first.text}:${last.text}`, rectangle: joined(first.rectangle, last.rectangle), kind: "area" };
}

function columns(random: Random): Item {
  const [first, last] = [between(random, 0, LAST_COLUMN), between(random, 0, LAST_COLUMN)];
  const text = `${anchor(random)}${letterAt(first)}:${anchor(random)}${letterAt(last)}`;
  const rectangle = { top: 1, bottom: ALL_ROWS, left: Math.min(first, last), right: Math.max(first, last), wholeLine: true };
  return { text, rectangle, kind: "columns" };
}

function rows(random: Random): Item {
  const [first, last] = [between(random, 1, LAST_ROW), between(random, 1, LAST_ROW)];
  const text = `${anchor(random)}${first}:${anchor(random)}${last}`;
  const rectangle = { top: Math.min(first, last), bottom: Math.max(first, last), left: 0, right: ALL_COLUMNS - 1, wholeLine: true };
  return { text, rectangle, kind: "rows" };
}

function indexCall(random: Random): Item {
  const [row, column] = [between(random, 1, INDEX_SPAN), between(random, 1, INDEX_SPAN)];
  const rectangle = { top: row, bottom: row, left: column - 1, right: column - 1, wholeLine: false };
  return { text: `INDEX(A1:H10,${row},${column})`, rectangle, kind: "call" };
}

function offsetCall(random: Random): Item {
  const [row, column] = [between(random, 0, MOST_OFFSET_ROWS), between(random, 0, MOST_OFFSET_COLUMNS)];
  const [height, width] = [between(random, 1, MOST_OFFSET_SIZE), between(random, 1, MOST_OFFSET_SIZE)];
  const rectangle = { top: row + 1, bottom: row + height, left: column, right: column + width - 1, wholeLine: false };
  return { text: `OFFSET(A1,${row},${column},${height},${width})`, rectangle, kind: "call" };
}

/** The rectangle as a reference: a whole column or row span where it holds a whole line, else two cells. */
function writtenRectangle({ top, left, bottom, right, wholeLine }: Rectangle): string {
  if (!wholeLine) return `${columnName(left)}${top}:${columnName(right)}${bottom}`;
  return top === 1 && bottom === ALL_ROWS ? `${columnName(left)}:${columnName(right)}` : `${top}:${bottom}`;
}

const ITEMS: readonly ((random: Random) => Item)[] = [cell, area, columns, rows, indexCall, offsetCall];

/** Two or three items whose parts group as Excel's areas, a call never beside a whole line, and never both
 *  whole columns and whole rows (the whole grid, where the formulas themselves would be read). */
function items(random: Random): Item[] {
  const drawn = Array.from({ length: between(random, 2, 3) }, () => pick(random, ITEMS)(random));
  const lineKind = drawn.find((item) => item.kind === "columns" || item.kind === "rows")?.kind;
  const kept = drawn.map((item) =>
    lineKind !== undefined && (item.kind === "call" || (item.kind !== lineKind && item.rectangle.wholeLine)) ? cell(random) : item,
  );
  const [first, second] = kept;
  const lineAfterCell = first?.kind === "cell" && (second?.kind === "columns" || second?.kind === "rows");
  return lineAfterCell ? [second, first, ...kept.slice(2)].filter((item): item is Item => item !== undefined) : kept;
}

/** A chain of three or more parts (or two ending in a call), and its bounding rectangle. */
export function generatedChain(random: Random): GeneratedChain {
  const drawn = items(random);
  const chain = drawn.map((item) => item.text).join(":");
  const isPlainRange = chain.split(":").length < 3 && drawn.every((item) => item.kind !== "call");
  if (isPlainRange) return generatedChain(random);
  return { chain, rectangle: writtenRectangle(drawn.map((item) => item.rectangle).reduce(joined)) };
}
