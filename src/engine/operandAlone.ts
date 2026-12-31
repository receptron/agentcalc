import { isCellArray } from "./cellArray";
import { lastUnreadPlace } from "./readsNothingBefore";
import { oneCellReading } from "./oneCellReading";
import { blankedLiterals } from "./percentOperator";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

/** An operand a decision kept for its choice: where it is written in the choice, and its text. */
export interface KeptOperand {
  place: number;
  text: string;
}

// Number literals, arithmetic and comparison operators, brackets and spaces: nothing that draws, reads or names.
const DRAWS_NOTHING = /^[\d.\s+\-*/^<>=()%]*$/;

/** Whether `operand` stands alone in the argument written `arg` at `start` in its choice: PERMITTED only where it is
 *  written at its place inside the argument and everything else there is a number literal, an arithmetic or comparison
 *  operator, a bracket or a space, so nothing beside it draws or reads. */
export function standsAlone(arg: string, start: number, { place, text }: KeptOperand): boolean {
  if (!Number.isInteger(start) || !Number.isInteger(place) || start < 0 || text.length === 0) return false;
  const offset = place - start;
  if (offset < 0 || offset + text.length > arg.length || !arg.startsWith(text, offset)) return false;
  return DRAWS_NOTHING.test(arg.slice(0, offset) + arg.slice(offset + text.length));
}

/** Whether the decider written `decider` at `start` in its choice is decided by one kept operand standing alone in it,
 *  the only kept operand inside it. */
export function isDecidedByKept(decider: string, start: number, kept: readonly KeptOperand[]): boolean {
  const inside = kept.filter(({ place, text }) => place >= start && place + text.length <= start + decider.length);
  const [only] = inside;
  return inside.length === 1 && only !== undefined && standsAlone(decider, start, only);
}

/** Whether every value kept for an operand is a table of more than one cell. */
export const isManyCellsEach = (values: readonly FormulaValue[]): boolean =>
  values.length > 0 && values.every((value) => isCellArray(value) && (value.length > 1 || (value[0]?.length ?? 0) > 1));

const isOneCellEach = (values: readonly FormulaValue[]): boolean =>
  values.length > 0 && values.every((value) => isCellArray(value) && value.length === 1 && value[0]?.length === 1);

/** Whether a value kept for `operand` in `choice` may cross a rewrite of it or stand for its held decision: PERMITTED
 *  only with nothing read before it (readsNothingBefore.ts), as what is read before may draw again and shift the draws
 *  the kept value was decided by; and only for tables of more than one cell, or one-cell tables of a whole drawing
 *  argument beside arguments that draw nothing (oneCellReading.ts) in a cell formula whose only draw it is
 *  (`drawsOnlyIn`, each of `cellFormulas`), as any other one-cell table is read again by the choice's own reading when
 *  its lift falls back, a handed one turns away the hold of a draw beside it, and another held decision may draw first. */
export function isHandedAcross(choice: string, operand: KeptOperand, values: readonly FormulaValue[], cellFormulas: readonly string[]): boolean {
  if (operand.place > lastUnreadPlace(choice)) return false;
  if (isManyCellsEach(values)) return true;
  const isOnlyDraw = cellFormulas.length > 0 && cellFormulas.every((formula) => drawsOnlyIn(formula, operand.text));
  return isOneCellEach(values) && isOnlyDraw && oneCellReading(choice)(operand.place, operand.text);
}

// Calls that neither draw, nor take a callback, nor read a name: what may stand in a cell formula beside its one draw.
const CALLS_BESIDE_DRAW: ReadonlySet<string> = new Set([
  "IF",
  "IFS",
  "IFERROR",
  "IFNA",
  "CHOOSE",
  "SWITCH",
  "NOT",
  "AND",
  "OR",
  "ISNUMBER",
  "ISERROR",
  "ISNA",
  "ISREF",
  "ISBLANK",
  "SUM",
  "COUNT",
  "COUNTA",
  "MAX",
  "MIN",
  "AVERAGE",
  "ROWS",
  "COLUMNS",
  "SINGLE",
  "INDEX",
  "TAKE",
  "DROP",
  "OFFSET",
  "XLOOKUP",
  "SEQUENCE",
  "SORT",
  "ABS",
  "ROUND",
  "INT",
]);
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
const LOGICAL_WORD = /^(?:TRUE|FALSE)$/i;

/** Whether `formula` writes `operand` once and, past it, only what is PERMITTED: calls in `calls`, cells
 *  of this sheet, logicals, numbers, text, error literals and operators. Anything else (another draw, a function handed
 *  by name, a defined name, another sheet) may draw before the operand or be read otherwise than by its LET form. */
export function drawsOnlyIn(formula: string, operand: string, calls: ReadonlySet<string> = CALLS_BESIDE_DRAW): boolean {
  const pieces = formula.split(operand);
  if (operand.length === 0 || pieces.length !== 2) return false;
  const tokens = formulaTokens(blankedLiterals(pieces.join("0")), SPREADSHEET_ERRORS);
  return tokens.every((token, at) => isPermittedBesideDraw(token, tokens[at + 1], calls));
}

const isPermittedBesideDraw = ({ kind, text }: FormulaToken, next: FormulaToken | undefined, calls: ReadonlySet<string>): boolean => {
  if (kind === "sheet" || (kind === "other" && text === "!")) return false;
  if (kind !== "word") return true;
  return next?.text === "(" ? calls.has(text.toUpperCase()) : CELL.test(text) || LOGICAL_WORD.test(text);
};
