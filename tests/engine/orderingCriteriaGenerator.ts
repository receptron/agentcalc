// Generated workbooks whose COUNTIF / COUNTIFS / SUMIF / SUMIFS / AVERAGEIF(S) / MAXIFS formulas test
// ordering criteria (`">"&A3`, `"<=b"`, `"<>2"`) against columns of stored texts and numbers — whole,
// fractional, negative, large, numeric text, accented and Japanese text, formulas' empty text — and
// sometimes against columns that also hold a blank, a logical or an error, which are not indexed.

import { pick, type Random } from "./seededRandom.ts";
import { between, place, type GeneratedCell, type GeneratedSheet } from "./gridReadGenerator.ts";

const WHOLE: GeneratedCell[] = [0, 1, 2, 3, 3, 5, -1, -4, 10, 100, 2 ** 40, -(2 ** 40)];
const FRACTIONAL: GeneratedCell[] = [0.1, 0.2, 2.5, -0.5, 1e-9, 1e15 + 0.5];
const TEXTS: GeneratedCell[] = ["a", "B", "b", "abc", "é", "e", "x", "Z", "3", "10", "あ", "ア", "1/2/2020", " 5", "TRUE", ">", { v: '=""' }];
const UNINDEXED: GeneratedCell[] = [null, true, false, { v: "=1/0" }, { v: "=NA()" }];
const FORMULA_NUMBERS: GeneratedCell[] = [{ v: "=1+1" }, { v: "=ROW()" }, { v: "=0.1+0.2" }];
const TARGETS = ["0", "1", "2", "3", "2.5", "-1", "10", "1e20", "-0", "a", "b", "e", "é", "x", "あ", "3", '"10"', "1/2/2020", " 5", "TRUE", "=", ">"];
const OPERATORS = [">", ">=", "<", "<=", "<>", "!=", "=", "", "=>", "<<"];
const COLUMNS = ["A", "B", "C"];
const MAX_ROWS = 14;
/** Column E, outside the ranges. */
export const FORMULA_COLUMN = 4;
const MAX_FORMULAS = 8;
const UNINDEXED_SHARE = 0.15;
const FRACTION_SHARE = 0.3;

/** A column's palette: whole numbers and texts, sometimes fractions, sometimes cells the index skips. */
function columnPalette(random: Random): GeneratedCell[] {
  const palette = [...WHOLE, ...TEXTS, ...FORMULA_NUMBERS];
  if (random() < FRACTION_SHARE) palette.push(...FRACTIONAL);
  if (random() < UNINDEXED_SHARE) palette.push(...UNINDEXED);
  return palette;
}

/** A criteria argument: an operator and a target written in the formula, or joined to a cell. */
function criteria(random: Random, rows: number): string {
  const operator = pick(random, OPERATORS);
  const cell = `${pick(random, COLUMNS)}${between(random, 1, rows)}`;
  const kinds = [() => `"${operator}${pick(random, TARGETS).replaceAll('"', '""')}"`, () => `"${operator}"&${cell}`, () => cell];
  return pick(random, kinds)();
}

/** A column range over the rows, sometimes a row short, so that sizes differ. */
function columnRange(random: Random, rows: number): string {
  const column = pick(random, COLUMNS);
  return `${column}1:${column}${random() < 0.1 ? Math.max(1, rows - 1) : rows}`;
}

function criteriaFormula(random: Random, rows: number): string {
  const range = (): string => columnRange(random, rows);
  const condition = (): string => `${range()},${criteria(random, rows)}`;
  const kinds = [
    () => `=COUNTIF(${condition()})`,
    () => `=COUNTIFS(${condition()})`,
    () => `=COUNTIFS(${condition()},${condition()})`,
    () => `=SUMIF(${condition()})`,
    () => `=SUMIF(${condition()},${range()})`,
    () => `=SUMIFS(${range()},${condition()})`,
    () => `=SUMIFS(${range()},${condition()},${condition()})`,
    () => `=AVERAGEIF(${condition()},${range()})`,
    () => `=AVERAGEIFS(${range()},${condition()})`,
    () => `=MAXIFS(${range()},${condition()})`,
  ];
  return pick(random, kinds)();
}

/** One sheet: three columns of generated values over some rows, and criteria formulas in column E. */
export function orderingCriteriaWorkbook(random: Random): GeneratedSheet[] {
  const rows = between(random, 1, MAX_ROWS);
  const palettes = COLUMNS.map(() => columnPalette(random));
  const data = Array.from({ length: rows }, () => palettes.map((palette) => pick(random, palette)));
  Array.from({ length: between(random, 1, MAX_FORMULAS) }, (_, row) => row).forEach((row) =>
    place(data, row, FORMULA_COLUMN, { v: criteriaFormula(random, rows) }),
  );
  return [{ name: "Sheet1", data }];
}
