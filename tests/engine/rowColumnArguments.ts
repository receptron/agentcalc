// Generated ROW, COLUMN, ROWS and COLUMNS calls over an argument that is a value (an IF, CHOOSE or calculation
// answering values, errors placed anywhere in it) or a reference (written, chosen by IF or CHOOSE, or named by
// INDIRECT), each read directly or through ERROR.TYPE, INDEX, ROWS, COLUMNS or SUM, with the answer Excel's rule
// gives: a value's elements are #VALUE!, an error element staying its own error; ROWS/COLUMNS count a scalar as
// one cell; a reference answers its positions.

import { pick, type Random } from "./seededRandom.ts";

export type Answer = string | number;
export type Written = string | number | boolean;

export interface RowColumnCase {
  formula: string;
  setup: Record<string, Written>;
  /** The answers from the formula's cell on, rows then columns. */
  expected: Answer[][];
  /** Whether the argument is a value (true) or a reference (false). */
  readsValue: boolean;
}

const ERROR_TYPES: Readonly<Record<string, number>> = { "#NULL!": 1, "#DIV/0!": 2, "#VALUE!": 3, "#REF!": 4, "#NAME?": 5, "#NUM!": 6, "#N/A": 7 };
const ERRORS = Object.keys(ERROR_TYPES);
const PLAIN: readonly Written[] = [1, 7, 42, "a", true];
const ERROR_SHARE = 0.5;
const MAX_SIDE = 3;
/** Where the generated argument's range starts: row 2, column B (0-based). */
const ORIGIN = { row: 1, col: 1 };
export const FORMULA_CELL = { row: 9, col: 7 };

const isError = (element: Written): element is string => typeof element === "string" && element in ERROR_TYPES;
const side = (random: Random): number => 1 + Math.floor(random() * MAX_SIDE);
const element = (random: Random): Written => (random() < ERROR_SHARE ? pick(random, ERRORS) : pick(random, PLAIN));
const grid = (random: Random, rows: number, cols: number): Written[][] =>
  Array.from({ length: rows }, () => Array.from({ length: cols }, () => element(random)));

const columnLetters = (col: number): string => (col < 26 ? "" : columnLetters(Math.floor(col / 26) - 1)) + String.fromCharCode(65 + (col % 26));
const address = (row: number, col: number): string => `${columnLetters(col)}${row + 1}`;
const literal = (value: Written): string => (typeof value === "string" && !isError(value) ? `"${value}"` : String(value).toUpperCase());
const constant = (rows: Written[][]): string => `{${rows.map((row) => row.map(literal).join(",")).join(";")}}`;
const ones = (rows: Written[][]): string => constant(rows.map((row) => row.map(() => 1)));

/** A value's position answers: each element #VALUE!, an error element its own error. */
const positionsOfValue = (rows: Written[][]): Answer[][] => rows.map((row) => row.map((value) => (isError(value) ? value : "#VALUE!")));

interface Argument {
  text: string;
  setup: Record<string, Written>;
  /** What ROWS and COLUMNS read: a value's elements, a reference's row numbers. */
  contents: Written[][];
  /** ROW's and COLUMN's answers for the argument, by axis. */
  positions: Record<"row" | "column", Answer[][]>;
  rows: number;
  cols: number;
  readsValue: boolean;
}

/** The range at ORIGIN holding `rows`, its error cells written as formulas. */
function rangeSetup(rows: Written[][]): Record<string, Written> {
  const cells = rows.flatMap((row, r) => row.map((value, c) => [address(ORIGIN.row + r, ORIGIN.col + c), isError(value) ? `=${value}` : value] as const));
  return Object.fromEntries(cells);
}

const rangeText = (rows: number, cols: number): string => `${address(ORIGIN.row, ORIGIN.col)}:${address(ORIGIN.row + rows - 1, ORIGIN.col + cols - 1)}`;

/** A value argument holding `elements`, written in one of the ways that answer them as they are. */
function valueArgument(random: Random, elements: Written[][]): Argument {
  const rows = elements.length;
  const cols = elements[0]?.length ?? 1;
  const range = rangeText(rows, cols);
  const single = elements[0]?.[0] ?? 1;
  const written = pick(random, [
    { text: `IF(${ones(elements)}=1,${constant(elements)})`, setup: {} },
    { text: `CHOOSE(${ones(elements)},${constant(elements)})`, setup: {} },
    { text: `IF(${range}<>"zz",${range})`, setup: rangeSetup(elements) },
    ...(rows * cols === 1 ? [{ text: `IF(TRUE,${literal(single)})`, setup: {} }] : []),
  ]);
  const positions = positionsOfValue(elements);
  return { ...written, contents: elements, positions: { row: positions, column: positions }, rows, cols, readsValue: true };
}

/** A reference argument to a range of `rows` by `cols` at ORIGIN, written, chosen or named by INDIRECT. */
function referenceArgument(random: Random, rows: number, cols: number): Argument {
  const range = rangeText(rows, cols);
  const text = pick(random, [range, `IF(TRUE,${range})`, `CHOOSE(1,${range})`, `IF(FALSE,0,${range})`, `INDIRECT("${range}")`]);
  const rowNumbers = Array.from({ length: rows }, (_, r) => [ORIGIN.row + r + 1]);
  const columnNumbers = [Array.from({ length: cols }, (_, c) => ORIGIN.col + c + 1)];
  return { text, setup: {}, contents: rowNumbers, positions: { row: rowNumbers, column: columnNumbers }, rows, cols, readsValue: false };
}

const errorType = (answer: Written): Answer => (isError(answer) ? (ERROR_TYPES[answer] ?? "#N/A") : "#N/A");

/** The error a table of one cell is, which ROWS and COLUMNS answer for it. */
const soleError = (cells: Written[][]): Answer | undefined => {
  const only = cells.length === 1 && cells[0]?.length === 1 ? cells[0][0] : undefined;
  return only !== undefined && isError(only) ? only : undefined;
};

/** SUM over ERROR.TYPE of the answers: the first non-error's #N/A, else the total of their error types. */
function summedErrorTypes(answers: Answer[][]): Answer {
  const types = answers.flat().map(errorType);
  return types.find((type) => typeof type === "string") ?? types.reduce<number>((total, type) => total + Number(type), 0);
}

/** The size ROWS or COLUMNS answer for `cells`: their count along the axis, or the error a one-cell table is. */
const sizeOf = (cells: Written[][], axis: "row" | "column"): Answer => soleError(cells) ?? (axis === "row" ? cells.length : (cells[0]?.length ?? 1));

type Reader = (argument: Argument) => { formula: string; expected: Answer[][] };

const READERS: readonly Reader[] = [
  (a) => ({ formula: `ROW(${a.text})`, expected: a.positions.row }),
  (a) => ({ formula: `COLUMN(${a.text})`, expected: a.positions.column }),
  (a) => ({ formula: `ROWS(${a.text})`, expected: [[a.readsValue ? sizeOf(a.contents, "row") : a.rows]] }),
  (a) => ({ formula: `COLUMNS(${a.text})`, expected: [[a.readsValue ? sizeOf(a.contents, "column") : a.cols]] }),
  (a) => ({ formula: `ROWS(ROW(${a.text}))`, expected: [[sizeOf(a.positions.row, "row")]] }),
  (a) => ({ formula: `COLUMNS(COLUMN(${a.text}))`, expected: [[sizeOf(a.positions.column, "column")]] }),
  (a) => ({ formula: `SUM(ERROR.TYPE(COLUMN(${a.text})))`, expected: [[summedErrorTypes(a.positions.column)]] }),
  (a) => ({ formula: `SUM(ERROR.TYPE(ROW(${a.text})))`, expected: [[summedErrorTypes(a.positions.row)]] }),
];

/** INDEX of ROW's or COLUMN's answer at its last element, read as it is or through ERROR.TYPE. */
function indexReader(argument: Argument, axis: "row" | "column", typed: boolean): { formula: string; expected: Answer[][] } {
  const answers = argument.positions[axis];
  const [row, col] = [answers.length, answers[0]?.length ?? 1];
  const picked = answers[row - 1]?.[col - 1] ?? "#REF!";
  const call = `INDEX(${axis.toUpperCase()}(${argument.text}),${row},${col})`;
  return typed ? { formula: `ERROR.TYPE(${call})`, expected: [[errorType(picked)]] } : { formula: call, expected: [[picked]] };
}

/** One generated case: an argument, value or reference, read one way. */
export function generatedCase(random: Random): RowColumnCase {
  const [rows, cols] = [side(random), side(random)];
  const argument = random() < ERROR_SHARE ? valueArgument(random, grid(random, rows, cols)) : referenceArgument(random, rows, cols);
  const readers: Reader[] = [...READERS, (a) => indexReader(a, "row", true), (a) => indexReader(a, "column", true), (a) => indexReader(a, "column", false)];
  const read = pick(random, readers)(argument);
  return { formula: `=${read.formula}`, setup: argument.setup, expected: read.expected, readsValue: argument.readsValue };
}
