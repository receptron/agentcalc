// Generated workbooks whose SUMPRODUCT arguments are expressions over tall ranges reaching past the
// sheet's data, the expressions answered row by row (rowLocalExpression.ts) and some that are not:
// comparisons, arithmetic, `--`, value functions, IF and IFERROR, text, decimals and error cells, so
// fillers are blank, whole, fractional or errors. Some shapes must be refused: ROW, an aggregate of the
// range, ranges of different heights, a space, an array constant. A table spilling into the ranges, a
// value far down the column and ranges on the other sheet move where the sheet ends.

import { pick, type Random } from "./seededRandom.ts";
import { place, type GeneratedCell, type GeneratedSheet } from "./gridReadGenerator.ts";

const HEIGHTS = [3, 20, 600, 2500, 2500, 2500];
const COLUMNS = ["A", "B", "C", "D"];
const PREFIXES = ["", "", "Sheet2!"];
const VALUES: GeneratedCell[] = [1, 2, 0, -1, 2.5, 0.1, "x", "x", "a", "", true, false, null, null, { v: "=1/0" }, { v: "=NA()" }, { v: '=""' }];
const CLEAN_VALUES: GeneratedCell[] = [1, 2, 3, 0, -1, 2.5, 0.1, "", true, false, null, null, null];
const FORMULAS = ["=SEQUENCE(3)", "=B1*2", "=Sheet1!H1", "=SEQUENCE(1,2)"];
const LITERALS = ["0", "1", "2.5", "0.1", "-1", '"x"', '""', '"a"', "TRUE", "#N/A", "1/0", "3"];
const CLEAN_LITERALS = ["0", "1", "2", "2.5", "0.1", "-1", "TRUE", "3"];
const CLEAN_SHARE = 0.6;

/** The values and literals one workbook draws from: some workbooks keep to numbers, blanks and logicals,
 *  so that their sums are numbers rather than the first error met. */
interface Palette {
  values: GeneratedCell[];
  literals: string[];
}
const CELLS = ["C1", "B2", "Sheet2!A1", "H1", "$A$3", "C1:D1"];
const OPERATORS = ["+", "-", "*", "/", "&", "=", "<>", ">", "<", ">=", "^"];
const ROW_LOCAL_CALLS = ["N", "ISBLANK", "ISNUMBER", "LEN", "T", "ABS", "NOT", "ISTEXT", "UPPER", "INT", "ISERROR", "VALUE"];
const REFUSED_CALLS = ["ROW", "SUM", "COUNTBLANK", "ROWS", "COUNTA"];
const MAX_DEPTH = 3;
const DATA_ROWS = 8;
const DATA_COLUMNS = 5;
const FAR_ROWS = [400, 2600];
const ONE_HEIGHT_SHARE = 0.9;
const FORMULA_SHARE = 0.1;
const FAR_SHARE = 0.2;

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

/** The rows and how many columns one formula's ranges span, mostly shared by all of them. */
interface Span {
  height: number;
  top: number;
  width: number;
}

/** A range of the span's rows and width, from any column, on either sheet. */
function rangeOf(random: Random, { height, top, width }: Span): string {
  const left = between(random, 0, COLUMNS.length - width);
  return `${pick(random, PREFIXES)}${COLUMNS[left] ?? "A"}${top}:${COLUMNS[left + width - 1] ?? "A"}${top + height - 1}`;
}

const anySpan = (random: Random): Span => ({ height: pick(random, HEIGHTS), top: between(random, 1, 3), width: between(random, 1, 2) });

const spanRange = (random: Random, span: Span): string => rangeOf(random, random() < ONE_HEIGHT_SHARE ? span : anySpan(random));

function atom(random: Random, span: Span, palette: Palette): string {
  const kinds = [() => spanRange(random, span), () => spanRange(random, span), () => pick(random, palette.literals), () => pick(random, CELLS)];
  return pick(random, kinds)();
}

function compound(random: Random, span: Span, palette: Palette, depth: number): string {
  const inner = (): string => expression(random, span, palette, depth + 1);
  const kinds = [
    () => `${inner()}${pick(random, OPERATORS)}${inner()}`,
    () => `(${inner()}${pick(random, OPERATORS)}${inner()})`,
    () => `--(${inner()})`,
    () => `-${inner()}`,
    () => `${pick(random, ROW_LOCAL_CALLS)}(${inner()})`,
    () => `${pick(random, ROW_LOCAL_CALLS)}(${inner()})`,
    () => `IF(${inner()},${inner()},${inner()})`,
    () => `IFERROR(${inner()},0)`,
    () => `MOD(${inner()},3)`,
    () => `ROUND(${inner()},1)`,
    () => `${pick(random, REFUSED_CALLS)}(${spanRange(random, span)})`,
    () => `(${inner()} ${pick(random, OPERATORS)} ${inner()})`,
    () => `(${inner()}*{1,2})`,
  ];
  return pick(random, kinds)();
}

function expression(random: Random, span: Span, palette: Palette, depth = 0): string {
  const atomShare = depth === 0 ? 0.1 : 0.35;
  return depth >= MAX_DEPTH || random() < atomShare ? atom(random, span, palette) : compound(random, span, palette, depth);
}

/** A SUMPRODUCT over expressions and ranges of mostly one span. */
function sumproductFormula(random: Random, palette: Palette): string {
  const span = anySpan(random);
  const expressionText = (): string => expression(random, span, palette);
  const kinds = [
    () => `=SUMPRODUCT(${expressionText()})`,
    () => `=SUMPRODUCT(${expressionText()})`,
    () => `=SUMPRODUCT(${expressionText()},${spanRange(random, span)})`,
    () => `=SUMPRODUCT(${expressionText()},${expressionText()})`,
    () => `=SUMPRODUCT(${spanRange(random, span)},${expressionText()},${expressionText()})`,
  ];
  return pick(random, kinds)();
}

function dataSheet(random: Random, name: string, palette: Palette): GeneratedSheet {
  const cell = (): GeneratedCell => (random() < FORMULA_SHARE ? { v: pick(random, FORMULAS) } : pick(random, palette.values));
  const data = Array.from({ length: between(random, 1, DATA_ROWS) }, () => Array.from({ length: between(random, 0, DATA_COLUMNS) }, cell));
  if (random() < FAR_SHARE) place(data, pick(random, FAR_ROWS) - 1, between(random, 0, 1), pick(random, palette.values));
  return { name, data: Array.from({ length: data.length }, (_, row) => data[row] ?? []) };
}

/** Rows and columns enough for every range and far value to lie inside sheets written out with blank cells. */
export const PADDED_ROWS = 2700;
export const PADDED_COLUMNS = 9;

/** The column the formulas stand in, H: outside the ranges, though some formulas read it. */
export const FORMULA_COLUMN = 7;

/** Two sheets of values and a few SUMPRODUCT formulas in Sheet1's column H. */
export function rowLocalWorkbook(random: Random): GeneratedSheet[] {
  const palette = random() < CLEAN_SHARE ? { values: CLEAN_VALUES, literals: CLEAN_LITERALS } : { values: VALUES, literals: LITERALS };
  const sheets = [dataSheet(random, "Sheet1", palette), dataSheet(random, "Sheet2", palette)];
  const first = sheets[0]?.data ?? [];
  Array.from({ length: between(random, 2, 6) }, (_, row) => row).forEach((row) => place(first, row, FORMULA_COLUMN, { v: sumproductFormula(random, palette) }));
  return sheets;
}
