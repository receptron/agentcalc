// Generated argument mixes for the A functions: a column of cells, and arguments that are references
// into it, values written as arguments, and array constants (bare, chosen by IF or in parentheses), each with the
// numbers Excel's recorded answers say it counts as. See src/engine/aFamilyReading.ts.

import { pick, type Random } from "./seededRandom.ts";

type Counted = number | "#N/A" | "#VALUE!";
export type Cell = string | number | boolean;

/** What a value counts as: AVERAGEA's reading (text inside an array constant as 0), the others'. */
interface Reading {
  averageA: Counted[];
  others: Counted[];
}

export interface Argument {
  text: string;
  reading: Reading;
}

export interface Mix {
  column: Cell[];
  args: Argument[];
}

const both = (counted: Counted[]): Reading => ({ averageA: counted, others: counted });

const CELLS: readonly [Cell, Counted[]][] = [
  [0, [0]],
  [1, [1]],
  [2.5, [2.5]],
  [-3, [-3]],
  ["x", [0]],
  ["", []],
  [true, [1]],
  [false, [0]],
  ["=NA()", ["#N/A"]],
  ['=""', [0]],
];

const WRITTEN: readonly [string, Counted][] = [
  ["3", 3],
  ["-1.5", -1.5],
  ["TRUE", 1],
  ["FALSE", 0],
  ['"5"', 5],
  ['"x"', "#VALUE!"],
  ['""', "#VALUE!"],
  ["NA()", "#N/A"],
  ['IF(TRUE,"",1)', "#VALUE!"],
  ['IF(TRUE,"4",1)', 4],
];

const ELEMENTS: readonly [string, Reading][] = [
  ["1", both([1])],
  ["-2", both([-2])],
  ["0.5", both([0.5])],
  ["TRUE", both([])],
  ["FALSE", both([])],
  ['"x"', { averageA: [0], others: [] }],
  ['"1"', { averageA: [0], others: [] }],
  ['""', { averageA: [0], others: [] }],
  ["#N/A", both(["#N/A"])],
];

const MAX_COLUMN = 5;
const MAX_ELEMENTS = 4;
const MAX_ARGS = 3;

const lengthUpTo = (random: Random, most: number): number => 1 + Math.floor(random() * most);

function referenceArgument(random: Random, column: readonly (readonly [Cell, Counted[]])[]): Argument {
  const from = Math.floor(random() * column.length);
  const to = from + Math.floor(random() * (column.length - from));
  const text = from === to ? `A${from + 1}` : `A${from + 1}:A${to + 1}`;
  return { text, reading: both(column.slice(from, to + 1).flatMap(([, counted]) => counted)) };
}

/** How an array constant is written: bare, chosen by IF, or in parentheses. */
const ARRAY_WRITINGS: readonly ((constant: string) => string)[] = [(constant) => constant, (constant) => `IF(TRUE,${constant})`, (constant) => `(${constant})`];

function arrayArgument(random: Random): Argument {
  const elements = Array.from({ length: lengthUpTo(random, MAX_ELEMENTS) }, () => pick(random, ELEMENTS));
  const constant = `{${elements.map(([text]) => text).join(";")}}`;
  return {
    text: pick(random, ARRAY_WRITINGS)(constant),
    reading: { averageA: elements.flatMap(([, r]) => r.averageA), others: elements.flatMap(([, r]) => r.others) },
  };
}

function writtenArgument(random: Random): Argument {
  const [text, counted] = pick(random, WRITTEN);
  return { text, reading: both([counted]) };
}

function anyArgument(random: Random, column: readonly (readonly [Cell, Counted[]])[]): Argument {
  const shape = Math.floor(random() * 3);
  if (shape === 0) return referenceArgument(random, column);
  return shape === 1 ? writtenArgument(random) : arrayArgument(random);
}

/** A column of cells and one to a few arguments over it. */
export function generatedMix(random: Random): Mix {
  const column = Array.from({ length: lengthUpTo(random, MAX_COLUMN) }, () => pick(random, CELLS));
  const args = Array.from({ length: lengthUpTo(random, MAX_ARGS) }, () => anyArgument(random, column));
  return { column: column.map(([cell]) => cell), args };
}

/** The first error the mix counts, in argument order, or the numbers it counts. */
export function countedNumbers(mix: Mix, isAverageA: boolean): number[] | string {
  const counted = mix.args.flatMap(({ reading }) => (isAverageA ? reading.averageA : reading.others));
  const error = counted.find((value): value is "#N/A" | "#VALUE!" => typeof value === "string");
  return error ?? counted.filter((value): value is number => typeof value === "number");
}
