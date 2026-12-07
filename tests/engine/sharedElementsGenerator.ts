// Generated workbooks whose formulas hold expressions over ranges reaching far past the sheet's data
// (`SUMPRODUCT(--(A1:A4100="x"),B1:B4100)`), large enough that the elements whose range cells are blank
// there share one evaluation (arrayEvaluation.ts). The expressions mix comparisons, arithmetic, `--`,
// value functions, text, error cells, ranges of different sizes, and shapes that must not share: ROW
// and COLUMN of a range, names, reference operators, the formula's own cell. `paddedWorkbook` (from
// gridReadGenerator.ts) with `PADDED_ROWS` rows writes the same sheets out with blank cells, so every
// range lies inside the sheet and each element is evaluated on its own.

import { pick, type Random } from "./seededRandom.ts";
import type { GeneratedCell, GeneratedSheet } from "./gridReadGenerator.ts";

/** Heights at or past the sharing threshold, and a few small ones that pair badly with them. */
const HEIGHTS = [4096, 4100, 4100, 4500, 3, 20];
export const PADDED_ROWS = 4600;
export const PADDED_COLUMNS = 9;
const COLUMNS = ["A", "B", "C", "D"];
const PREFIXES = ["", "", "Sheet2!"];
const VALUES: GeneratedCell[] = [1, 2, 0, -1, 2.5, "x", "x", "a", "", true, false, null, null, { v: "=1/0" }, { v: "=NA()" }, { v: '=""' }];
const FORMULAS = ["=ROW()", "=SEQUENCE(2,2)", "=Sheet1!H1", "=B1*2"];
const LITERALS = ["0", "1", "2.5", "-1", '"x"', '""', '"a"', "TRUE", "#N/A", "1/0", "{1,2}", "{1;2;3}", '{"x",1}'];
const CELLS = ["C1", "B2", "Sheet2!A1", "H1", "$A$3"];
const OPERATORS = ["+", "-", "*", "/", "&", "=", "<>", ">", "<", ">=", "^"];
const VALUE_CALLS = ["N", "ISBLANK", "ISNUMBER", "LEN", "T", "ABS", "NOT", "ISTEXT", "UPPER"];
const REFERENCE_CALLS = ["ROW", "COLUMN"];
const MAX_DEPTH = 3;
const DATA_ROWS = 8;
const DATA_COLUMNS = 5;
/** A row inside the ranges' reach where a far value sometimes stands, so a kept cell lies among blanks. */
const FAR_ROW = 4097;

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

/** A range one or two columns wide of `height` rows from a top in the first rows. */
function rangeOf(random: Random, height: number, prefix = pick(random, PREFIXES)): string {
  const left = between(random, 0, COLUMNS.length - 2);
  const right = left + between(random, 0, 1);
  const top = between(random, 1, 3);
  return `${prefix}${COLUMNS[left] ?? "A"}${top}:${COLUMNS[right] ?? "A"}${top + height - 1}`;
}

/** The ranges of one formula: mostly one height, sometimes another. */
const formulaRange = (random: Random, height: number): string => rangeOf(random, random() < 0.85 ? height : pick(random, HEIGHTS));

function atom(random: Random, height: number): string {
  const kinds = [() => formulaRange(random, height), () => formulaRange(random, height), () => pick(random, LITERALS), () => pick(random, CELLS)];
  return pick(random, kinds)();
}

function compound(random: Random, height: number, depth: number): string {
  const inner = (): string => expression(random, height, depth + 1);
  const kinds = [
    () => `${inner()}${pick(random, OPERATORS)}${inner()}`,
    () => `(${inner()}${pick(random, OPERATORS)}${inner()})`,
    () => `--(${inner()})`,
    () => `-${inner()}`,
    () => `${pick(random, VALUE_CALLS)}(${inner()})`,
    () => `IF(${inner()},${inner()},${inner()})`,
    () => `IFERROR(${inner()},0)`,
    () => `${pick(random, REFERENCE_CALLS)}(${formulaRange(random, height)})`,
    () => `(${inner()} ${pick(random, OPERATORS)} ${inner()})`,
    () => `(${formulaRange(random, height)} ${formulaRange(random, height)})`,
    () => `LET(z,${inner()},z*2)`,
  ];
  return pick(random, kinds)();
}

function expression(random: Random, height: number, depth = 0): string {
  const atomShare = depth === 0 ? 0.1 : 0.35;
  return depth >= MAX_DEPTH || random() < atomShare ? atom(random, height) : compound(random, height, depth);
}

/** A formula reading an expression over ranges of mostly one height. */
function sharedFormula(random: Random): string {
  const height = pick(random, HEIGHTS.slice(0, 4));
  const expressionText = (): string => expression(random, height);
  const kinds = [
    () => `=SUMPRODUCT(${expressionText()})`,
    () => `=SUMPRODUCT(${expressionText()},${formulaRange(random, height)})`,
    () => `=SUMPRODUCT(${expressionText()},${expressionText()})`,
    () => `=SUM(${expressionText()})`,
    () => `=COUNT(${expressionText()})`,
    () => `=ROWS(${expressionText()})`,
    () => `=INDEX(${expressionText()},${pick(random, ["1", "4", "4097", "4100"])})`,
  ];
  return pick(random, kinds)();
}

function dataSheet(random: Random, name: string): GeneratedSheet {
  const cell = (): GeneratedCell => (random() < 0.1 ? { v: pick(random, FORMULAS) } : pick(random, VALUES));
  const data = Array.from({ length: between(random, 1, DATA_ROWS) }, () => Array.from({ length: between(random, 0, DATA_COLUMNS) }, cell));
  if (random() < 0.2) data[FAR_ROW - 1] = [pick(random, VALUES), pick(random, VALUES)];
  return { name, data: Array.from({ length: data.length }, (_, row) => data[row] ?? []) };
}

/** Writes `cell` at a place, lengthening the rows up to it with blanks left unwritten (null). */
function place(data: GeneratedCell[][], row: number, col: number, cell: GeneratedCell): void {
  while (data.length <= row) data.push([]);
  const cells = data[row] ?? [];
  while (cells.length < col) cells.push(null);
  cells[col] = cell;
}

/** The column the formulas stand in, H: outside the ranges, though some formulas read it. */
export const FORMULA_COLUMN = 7;

/** Two sheets of values and a few formulas in Sheet1's column H over expressions of huge ranges. */
export function sharedElementsWorkbook(random: Random): GeneratedSheet[] {
  const sheets = [dataSheet(random, "Sheet1"), dataSheet(random, "Sheet2")];
  const first = sheets[0]?.data ?? [];
  Array.from({ length: between(random, 1, 3) }, (_, row) => row).forEach((row) => place(first, row, FORMULA_COLUMN, { v: sharedFormula(random) }));
  return sheets;
}
