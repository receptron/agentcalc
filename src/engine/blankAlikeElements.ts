/**
 * Whether the elements of an expression over arrays (arrayEvaluation.ts) answer alike wherever their
 * pieces are written alike and each range operand's cell is blank past the sheet, so one element can
 * stand for all the others with the same pieces. That holds when the text around the operands reads
 * each cell only as a value: operators, literals, single cells and functions of values. A function of
 * the reference itself (ROW, CELL, OFFSET), a volatile one (RAND), a name or a user's function, or a
 * reference operator (`:`, an intersecting space, a union's comma) may tell one blank cell from
 * another, so the expression is then evaluated element by element. Pure.
 */
import type { ArrayOperand } from "./arrayExpression";
import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import type { SpreadsheetError } from "./spreadsheet-errors";

/** Built-in functions whose answer depends only on the values handed to them. */
// prettier-ignore
const VALUE_FUNCTIONS: ReadonlySet<string> = new Set([
  "ABS", "AND", "AVERAGE", "CEILING", "CHOOSE", "CODE", "CONCAT", "CONCATENATE", "COUNT", "COUNTA", "COUNTBLANK", "DATE", "DAY",
  "EVEN", "EXACT", "EXP", "FIND", "FLOOR", "HOUR", "IF", "IFERROR", "IFNA", "IFS", "INT", "ISBLANK", "ISERR", "ISERROR",
  "ISEVEN", "ISLOGICAL", "ISNA", "ISNONTEXT", "ISNUMBER", "ISODD", "ISTEXT", "LEFT", "LEN", "LN", "LOG", "LOG10", "LOWER",
  "MAX", "MID", "MIN", "MINUTE", "MOD", "MONTH", "N", "NOT", "ODD", "OR", "POWER", "PRODUCT", "PROPER", "REPT", "RIGHT",
  "ROUND", "ROUNDDOWN", "ROUNDUP", "SEARCH", "SECOND", "SIGN", "SQRT", "SUBSTITUTE", "SUM", "SWITCH", "T", "TEXT", "TRIM",
  "TRUNC", "UPPER", "VALUE", "WEEKDAY", "XOR", "YEAR",
]);

const OPERATORS: ReadonlySet<string> = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">"]);
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
const LOGICAL = /^(?:true|false)$/i;

/** One step of the text around the operands: a token, or an operand standing as one value. */
type Step = FormulaToken | "operand";

/** The text around the operands as steps, each operand one step, whitespace kept. */
function stepsAround(formula: string, operands: readonly ArrayOperand[]): Step[] {
  const gaps = operands.reduce<{ steps: Step[]; from: number }>(
    ({ steps, from }, { start, end }) => ({ steps: [...steps, ...formulaTokens(formula.slice(from, start)), "operand"], from: end }),
    { steps: [], from: 0 },
  );
  return [...gaps.steps, ...formulaTokens(formula.slice(gaps.from))];
}

const textOf = (step: Step | undefined): string => (step === undefined || step === "operand" ? "" : step.text);

/** Whether a space between `before` and `after` cannot be an intersection: an operator, a bracket
 *  or a separator stands on one side. */
const separatesNothing = (before: Step | undefined, after: Step | undefined): boolean =>
  [...OPERATORS, "(", ","].includes(textOf(before)) || [...OPERATORS, ")", ","].includes(textOf(after));

/** The steps with whitespace dropped, or null when a space could intersect two references. */
function significantSteps(steps: readonly Step[]): Step[] | null {
  const kept = steps.filter((step) => step === "operand" || !isWhitespace(step));
  const spaced = steps.flatMap((step, index) => (step !== "operand" && isWhitespace(step) ? [index] : []));
  const isSafe = (index: number): boolean => separatesNothing(kept[keptBefore(steps, index) - 1], kept[keptBefore(steps, index)]);
  return spaced.every(isSafe) ? kept : null;
}

/** How many significant steps come before `index`. */
const keptBefore = (steps: readonly Step[], index: number): number => steps.slice(0, index).filter((step) => step === "operand" || !isWhitespace(step)).length;

/** Whether a word reads as a value: a logical value, a cell, a sheet's name before "!", or a value
 *  function called. */
function wordReadsValue(word: string, next: Step | undefined): boolean {
  if (textOf(next) === "(") return VALUE_FUNCTIONS.has(word.toUpperCase());
  return LOGICAL.test(word) || CELL.test(word) || textOf(next) === "!";
}

/** Whether every step reads cells as values, brackets of a call holding its separators. */
function readsValuesOnly(steps: readonly Step[]): boolean {
  const brackets: ("call" | "group")[] = [];
  return steps.every((step, index) => {
    if (step === "operand" || ["text", "sheet", "error", "number"].includes(step.kind)) return true;
    if (step.kind === "word") return wordReadsValue(step.text, steps[index + 1]);
    if (step.text === "(") return brackets.push(bracketKind(steps[index - 1])) > 0;
    if (step.text === ")") return brackets.pop() !== undefined;
    if (step.text === ",") return brackets.at(-1) === "call";
    return OPERATORS.has(step.text) || step.text === "!";
  });
}

const bracketKind = (before: Step | undefined): "call" | "group" => (before !== undefined && before !== "operand" && before.kind === "word" ? "call" : "group");

/** Whether every element of `formula` whose range operands' cells are all blank answers alike given
 *  the same other pieces. */
export function elementsAlikeOverBlanks(formula: string, operands: readonly ArrayOperand[]): boolean {
  const steps = significantSteps(stepsAround(formula, operands));
  return steps !== null && readsValuesOnly(steps);
}

/** How a piece of one element stands: a blank cell of a range, a cell of a range that is kept (inside
 *  the sheet), or any other piece as written. */
export type ElementPiece = { blank: true } | { kept: true } | { written: string | SpreadsheetError };

/** The key an element shares with every element that answers alike — the same pieces written, a blank
 *  cell in the same places — or null when a piece is a kept cell: that element is evaluated on its own. */
export function sharedElementKey(pieces: readonly ElementPiece[]): string | null {
  if (pieces.some((piece) => "kept" in piece)) return null;
  return JSON.stringify(pieces.map((piece) => ("written" in piece ? pieceKey(piece.written) : null)));
}

const pieceKey = (written: string | SpreadsheetError): [string] | string => (typeof written === "string" ? written : [written.code]);
