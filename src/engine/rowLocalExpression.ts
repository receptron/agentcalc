/**
 * Whether an expression over tall ranges answers row by row: each row of its answer read from the same
 * row of every tall range and from nothing else that changes from row to row. Then every row whose
 * cells are all blank past the sheet answers as any other such row, and the expression can be
 * evaluated over its ranges cut one row past the sheet, that last row standing for all the rows below.
 * Told from the text alone: operators, literals, single cells, ranges one row high, and calls to
 * functions that take one value in each argument. Every range taller than one row must span the same
 * rows. A space (which may intersect), a union, an array constant, a name or any other function refuses. Pure.
 */
import { formulaTokens, type FormulaToken } from "./formulaTokens";

// prettier-ignore
const ROW_LOCAL_FUNCTIONS: ReadonlySet<string> = new Set([
  "ABS", "CODE", "DAY", "EXACT", "EXP", "HOUR", "IF", "IFERROR", "IFNA", "INT", "ISBLANK", "ISERR", "ISERROR", "ISEVEN",
  "ISLOGICAL", "ISNA", "ISNONTEXT", "ISNUMBER", "ISODD", "ISTEXT", "LEFT", "LEN", "LN", "LOG10", "LOWER", "MID", "MINUTE",
  "MOD", "MONTH", "N", "NOT", "POWER", "PROPER", "RIGHT", "ROUND", "ROUNDDOWN", "ROUNDUP", "SECOND", "SIGN", "SQRT", "T",
  "TRIM", "TRUNC", "UPPER", "VALUE", "YEAR",
]);
const OPERATORS: ReadonlySet<string> = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "%"]);
const CELL = /^(\$?[A-Z]{1,3}\$?)(\d+)$/i;
const LOGICAL = /^(?:TRUE|FALSE)$/i;

/** The ranges taller than one row, the rows they span (1-based), and the text with them cut to end at a given row. */
export interface TallRanges {
  firstRow: number;
  lastRow: number;
  /** Each tall range as written, its sheet included. */
  ranges: string[];
  cutAt: (lastRow: number) => string;
}

/** A reference read from the tokens: how many it takes, its text, its rows, and the token holding its lower end. */
interface Reference {
  length: number;
  text: string;
  rows: [number, number];
  lowerEnd: number;
}

const rowOf = (token: FormulaToken | undefined): number | null => {
  const match = CELL.exec(token?.text ?? "");
  return match ? Number(match[2]) : null;
};

/** The reference starting at token `at`; undefined when none starts there, null when one starts but is not plain. */
function referenceAt(tokens: readonly FormulaToken[], at: number): Reference | null | undefined {
  const sheeted = tokens[at + 1]?.text === "!" && (tokens[at]?.kind === "sheet" || tokens[at]?.kind === "word");
  const first = sheeted ? at + 2 : at;
  const top = rowOf(tokens[first]);
  // A name that reads as a cell (`LOG10`) is a call when "(" follows it.
  if (top === null || tokens[first + 1]?.text === "(") return sheeted ? null : undefined;
  if (tokens[first + 1]?.text !== ":") return { length: first + 1 - at, text: joined(tokens, at, first + 1), rows: [top, top], lowerEnd: first };
  const bottom = rowOf(tokens[first + 2]);
  if (bottom === null) return null;
  const rows: [number, number] = [Math.min(top, bottom), Math.max(top, bottom)];
  return { length: first + 3 - at, text: joined(tokens, at, first + 3), rows, lowerEnd: bottom >= top ? first + 2 : first };
}

const joined = (tokens: readonly FormulaToken[], from: number, to: number): string =>
  tokens
    .slice(from, to)
    .map(({ text }) => text)
    .join("");

/** What a scan keeps: the open brackets, and the references taller than one row. */
interface ScanState {
  brackets: ("call" | "group")[];
  tall: Reference[];
}

/** The index after the token at `at` when it reads as row by row, or null. */
function stepAt(tokens: readonly FormulaToken[], at: number, state: ScanState): number | null {
  const reference = referenceAt(tokens, at);
  if (reference === null) return null;
  if (reference !== undefined) {
    if (reference.rows[0] !== reference.rows[1]) state.tall.push(reference);
    return at + reference.length;
  }
  return tokenReadsRowByRow(tokens, at, state) ? at + 1 : null;
}

/** Whether one token that is not a reference keeps the expression row by row. */
function tokenReadsRowByRow(tokens: readonly FormulaToken[], at: number, state: ScanState): boolean {
  const token = tokens[at];
  if (token === undefined) return false;
  if (token.kind === "text" || token.kind === "number" || token.kind === "error") return true;
  if (token.kind === "word") return tokens[at + 1]?.text === "(" ? ROW_LOCAL_FUNCTIONS.has(token.text.toUpperCase()) : LOGICAL.test(token.text);
  if (token.text === "(") return state.brackets.push(tokens[at - 1]?.kind === "word" ? "call" : "group") > 0;
  if (token.text === ")") return state.brackets.pop() !== undefined;
  if (token.text === ",") return state.brackets.at(-1) === "call";
  return OPERATORS.has(token.text);
}

/** The tall ranges of an expression that answers row by row, or null (see the file's comment). */
export function rowLocalTallRanges(text: string): TallRanges | null {
  const tokens = formulaTokens(text);
  const state: ScanState = { brackets: [], tall: [] };
  const cursor = { at: 0 };
  while (cursor.at < tokens.length) {
    const next = stepAt(tokens, cursor.at, state);
    if (next === null) return null;
    cursor.at = next;
  }
  return state.brackets.length === 0 ? tallRangesOf(tokens, state.tall) : null;
}

/** The tall ranges found, when there is one at least and all span the same rows. */
function tallRangesOf(tokens: readonly FormulaToken[], tall: readonly Reference[]): TallRanges | null {
  const [first] = tall;
  if (first === undefined || !tall.every(({ rows }) => rows[0] === first.rows[0] && rows[1] === first.rows[1])) return null;
  const lowerEnds = new Set(tall.map(({ lowerEnd }) => lowerEnd));
  const cutAt = (lastRow: number): string =>
    tokens.map((token, index) => (lowerEnds.has(index) ? token.text.replace(CELL, (_match, column: string) => `${column}${lastRow}`) : token.text)).join("");
  return { firstRow: first.rows[0], lastRow: first.rows[1], ranges: tall.map(({ text }) => text), cutAt };
}
