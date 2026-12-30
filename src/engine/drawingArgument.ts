/**
 * Whether a LAMBDA call binds an argument that draws (`RAND()`, `OFFSET(A1,RAND(),0)`) once, as LET binds a value, so
 * every use of its parameter reads the one draw. Permitted, and nothing else, so that the LET reads as the call with
 * the drawn value written in for its parameter:
 * - the call is the whole text it is read in (`isWholeText`), so no caller reads the LET written for it;
 * - every argument that draws calls a drawing function outside its literals, names nothing but cells, ranges, sheets
 *   and the calls it makes (`namesOnlyCells`), and is one whole drawing OFFSET LET binds as its reference
 *   (`isWholeOffset`, `isHeldReference`) or answers a value and never a reference (`answersValue`);
 * - the body calculates a number with operators alone over its parameters and cells (`calculatesOver`,
 *   `answersNumber`), and uses each parameter only as an operand of a value operator (`inOperandPlaces`);
 * - the formula binds no name LET or a drawing function's (`namesDrawOrLet`), which would rebind the LET written.
 * Pure: the caller says how its text's literals end.
 */

import { isOnExcelGrid } from "./excelGrid";
import { runsOutsideFixedRowCells } from "./fixedRowColumn";
import { formulaTokens } from "./formulaTokens";
import { isHeldReference } from "./heldReferenceText";
import { stripOuterParens } from "./outerParens";
import type { QuoteRule } from "./stringLiterals";

const DRAWING_NAMES = String.raw`RAND|RANDBETWEEN|RANDARRAY|SAMPLE|LHS|RANDOM\.DRAW`;
const NAME_BEFORE = String.raw`(?<![\p{L}\p{N}_.\\])`;
// The calls that take the formula's next random numbers where they are written.
const DRAWING_CALL = new RegExp(String.raw`${NAME_BEFORE}(?:${DRAWING_NAMES})\s*\(`, "iu");
// LET or a drawing function's name written other than as a call: a name a LET or LAMBDA binds, or a function handed on.
const NAME_NOT_CALLED = new RegExp(String.raw`${NAME_BEFORE}(?:LET|${DRAWING_NAMES})(?![\p{L}\p{N}_.])(?!\s*\()`, "giu");
const VALUE_OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "%"]);
const ARITHMETIC_OPERATORS = new Set(["+", "-", "*", "/", "^", "%"]);
const NON_NUMBER_OPERATORS = new Set(["&", "=", "<", ">", ","]);
// Calls answering a value or a table, never a reference.
const VALUE_CALLS = new Set(
  ["RAND", "RANDBETWEEN", "RANDARRAY", "SAMPLE", "LHS", "RANDOM.DRAW", "FILTER", "SORT", "SORTBY", "UNIQUE", "SEQUENCE", "TEXT", "VALUE"].concat([
    "SUM",
    "AVERAGE",
    "MIN",
    "MAX",
    "COUNT",
    "COUNTA",
    "PRODUCT",
    "ROUND",
    "ABS",
    "INT",
    "MOD",
    "ROWS",
    "COLUMNS",
    "ROW",
    "COLUMN",
  ]),
);
const WHOLE_CALL = /^([A-Z][A-Z0-9.]*)\s*\(/i;
const OFFSET_NAME = "OFFSET";
const CELL_WORD = /^\$?[A-Z]{1,3}\$?\d+$/i;
const COLUMN_WORD = /^\$?[A-Z]{1,3}$/i;
const LOGICAL_WORD = /^(?:TRUE|FALSE)$/i;
// Excel's LET takes this many names, each with its value, before its calculation.
export const LET_MOST_NAMES = 126;

/** `text` with the inside of each literal, ended as `quotes` says, blanked to `_`, the length unchanged. */
function blankedWith(text: string, quotes: QuoteRule): string {
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < text.length) {
    const char = text[cursor.at] ?? "";
    const end = char === '"' || char === "'" ? quotes(text, cursor.at) : cursor.at + 1;
    pieces.push(end - cursor.at > 1 ? char + "_".repeat(end - cursor.at - 2) + (text[end - 1] ?? "") : char);
    cursor.at = end;
  }
  return pieces.join("");
}

/** The bracket depth after each character of literal-blanked `blanked`. */
function depthsAfter(blanked: string): number[] {
  const depths: number[] = [];
  Array.from(blanked).forEach((char) => depths.push((depths.at(-1) ?? 0) + (char === "(" || char === "{" ? 1 : 0) - (char === ")" || char === "}" ? 1 : 0)));
  return depths;
}

/** The characters of literal-blanked `blanked` outside its brackets. */
const outsideBrackets = (blanked: string): string[] => {
  const depths = depthsAfter(blanked);
  return Array.from(blanked).filter((_, at) => depths[at] === 0);
};

/** The name of the function literal-blanked `blanked` calls, when it is that one call whole; null otherwise. */
function wholeCallName(blanked: string): string | null {
  const call = WHOLE_CALL.exec(blanked);
  if (call === null) return null;
  const open = call[0].length - 1;
  const closesAtEnd = depthsAfter(blanked).findIndex((depth, at) => depth === 0 && at > open) === blanked.length - 1;
  return closesAtEnd ? (call[1] ?? "").toUpperCase() : null;
}

/** Whether literal-blanked `blanked` is one call, whole, of a function answering values. */
const callsForValue = (blanked: string): boolean => VALUE_CALLS.has(wholeCallName(blanked) ?? "");

/** Whether `text` is one OFFSET call, whole: a range joined to it reads as a value, as before. */
export const isWholeOffset = (text: string, quotes: QuoteRule): boolean => wholeCallName(blankedWhole(text, quotes)) === OFFSET_NAME;

/** `text` blanked and stripped of its outer brackets. */
const blankedWhole = (text: string, quotes: QuoteRule): string => blankedWith(stripOuterParens(text.trim(), quotes).trim(), quotes);

/** The nearest piece of `pieces` that is not spaces before each one, and after it; "" at an end. One pass each way, so
 *  a long text costs no more than its length. */
function solidNeighbours(pieces: readonly string[]): { before: string[]; after: string[] } {
  const nearest = (order: readonly number[]): string[] => {
    const found: string[] = Array.from({ length: pieces.length }, () => "");
    order.reduce((last, at) => {
      found[at] = last;
      const piece = pieces[at] ?? "";
      return piece.trim() === "" ? last : piece;
    }, "");
    return found;
  };
  const forward = pieces.map((_, at) => at);
  return { before: nearest(forward), after: nearest([...forward].reverse()) };
}

/** Whether `char`, the `+` or other character written after `before`, is a sign, which keeps a logical, a text or a
 *  reference as it is. */
const isUnaryPlus = (char: string, before: string): boolean =>
  char === "+" && (before === "" || before === "(" || before === "," || VALUE_OPERATORS.has(before));

/** Literal-blanked `blanked` with each number and error literal written as `0`: the `/` of `#N/A` and the sign of
 *  `1E-3` are no operators. */
const withLiteralsAsZero = (blanked: string): string =>
  formulaTokens(blanked)
    .map((token) => (token.kind === "error" || token.kind === "number" ? "0" : token.text))
    .join("");

/** The characters of literal-blanked `blanked` outside its brackets and literals, a sign `+` left out: it keeps a
 *  reference. */
function outsideButSigns(blanked: string): string[] {
  const operators = withLiteralsAsZero(blanked);
  const chars = Array.from(operators);
  const depths = depthsAfter(operators);
  const { before } = solidNeighbours(chars);
  return chars.flatMap((char, at) => (depths[at] === 0 && !isUnaryPlus(char, before[at] ?? "") ? [char] : []));
}

/** Whether `text` answers a value and never a reference: a value operator other than a sign `+` outside its brackets,
 *  or one call of a function answering values. */
export function answersValue(text: string, quotes: QuoteRule): boolean {
  const blanked = blankedWhole(text, quotes);
  return outsideButSigns(blanked).some((char) => VALUE_OPERATORS.has(char)) || callsForValue(blanked);
}

/** Whether `text` answers a number: an arithmetic operator other than a sign `+` outside its brackets, and no `&`,
 *  comparison or union comma there. */
export function answersNumber(text: string, quotes: QuoteRule): boolean {
  const outside = outsideButSigns(blankedWhole(text, quotes));
  return outside.some((char) => ARITHMETIC_OPERATORS.has(char)) && !outside.some((char) => NON_NUMBER_OPERATORS.has(char));
}

/** Whether `text`, its outer brackets stripped, holds a comma outside its brackets: a union, one argument of many. */
const joinsUnion = (text: string, quotes: QuoteRule): boolean => outsideBrackets(blankedWhole(text, quotes)).includes(",");

/** A word of a text with the solid pieces either side of it. */
interface PlacedWord {
  readonly word: string;
  readonly before: string;
  readonly after: string;
}

/** The words of literal-blanked `blanked`, each with the solid pieces either side of it. */
function placedWords(blanked: string): PlacedWord[] {
  const tokens = formulaTokens(blanked);
  const { before, after } = solidNeighbours(tokens.map((token) => token.text));
  return tokens.flatMap((token, at) => (token.kind === "word" ? [{ word: token.text, before: before[at] ?? "", after: after[at] ?? "" }] : []));
}

/** Whether `placed` is one of `names` or a cell on the grid, and no call or sheet. */
function isNameOrCell({ word, after }: PlacedWord, names: ReadonlySet<string>): boolean {
  if (after === "(" || after === "!" || word.endsWith("!")) return false;
  return names.has(word.toUpperCase()) || LOGICAL_WORD.test(word) || (CELL_WORD.test(word) && isOnExcelGrid(word));
}

/** Whether `text` calls no function and names nothing but `names` and cells: a calculation of operators alone, which
 *  holds no lazy argument, no draw of its own and no scope. */
export function calculatesOver(text: string, names: readonly string[], quotes: QuoteRule): boolean {
  const known = new Set(names.map((name) => name.toUpperCase()));
  return placedWords(blankedWith(text, quotes)).every((placed) => isNameOrCell(placed, known));
}

/** Whether `placed` names a cell, a column beside `:`, a sheet, a logical or a call rather than a name. */
function isCellOrCall({ word, before, after }: PlacedWord): boolean {
  const besideColon = after === ":" || before === ":";
  const onGrid = isOnExcelGrid(word.replace(/!$/, ""));
  const isCell = onGrid && (CELL_WORD.test(word) || (besideColon && COLUMN_WORD.test(word)));
  return after === "(" || after === "!" || word.endsWith("!") || isCell || LOGICAL_WORD.test(word);
}

/** Whether `text` names nothing but cells, ranges, sheets, logicals and the functions it calls: no name a scope binds. */
export function namesOnlyCells(text: string, quotes: QuoteRule): boolean {
  return placedWords(blankedWith(text, quotes)).every(isCellOrCall);
}

/** The first character of `chars` past spaces from `at`, stepping by `step`, or "" at an end, and where it is. */
function solidFrom(chars: readonly string[], at: number, step: 1 | -1): { char: string; at: number } {
  const cursor = { at: at + step };
  while (cursor.at >= 0 && cursor.at < chars.length && (chars[cursor.at] ?? "").trim() === "") cursor.at += step;
  return { char: chars[cursor.at] ?? "", at: cursor.at };
}

/** Whether the bracket at `at` in `chars` groups an operand: a value operator or an end beyond it, not a call's name. */
function groupsOperand(chars: readonly string[], at: number, step: 1 | -1): boolean {
  const beyond = solidFrom(chars, at, step).char;
  return beyond === "" || VALUE_OPERATORS.has(beyond);
}

/** Whether `chars[from]` to `chars[to - 1]` sit as an operand: beside value operators, ends or grouping brackets. */
function isOperandSpan(chars: readonly string[], from: number, to: number): boolean {
  const before = solidFrom(chars, from, -1);
  const after = solidFrom(chars, to - 1, 1);
  const beforeFits = before.char === "" || VALUE_OPERATORS.has(before.char) || (before.char === "(" && groupsOperand(chars, before.at, -1));
  const afterFits = after.char === "" || VALUE_OPERATORS.has(after.char) || (after.char === ")" && groupsOperand(chars, after.at, 1));
  return beforeFits && afterFits;
}

/** Whether every `mark` written in `marked` sits as an operand of a value operator. */
export function inOperandPlaces(marked: string, mark: string, quotes: QuoteRule): boolean {
  const chars = blankedWhole(marked, quotes).split("");
  return chars.every((char, at) => char !== mark || isOperandSpan(chars, at, at + 1));
}

/** Whether `text` from `from` to `to` is all of it but spaces: a call no caller in the text reads. */
export const isWholeText = (text: string, from: number, to: number): boolean => text.slice(0, from).trim() === "" && text.slice(to).trim() === "";

/** Whether `text` calls a drawing function outside its literals. */
export const callsDraw = (text: string, quotes: QuoteRule): boolean => DRAWING_CALL.test(blankedWith(text, quotes));

/** Whether a LAMBDA call binds its argument `text` once, as LET binds it. */
export function bindsDrawOnce(text: string, quotes: QuoteRule): boolean {
  const argument = stripOuterParens(text.trim(), quotes).trim();
  if (!callsDraw(argument, quotes) || !namesOnlyCells(argument, quotes) || joinsUnion(text, quotes)) return false;
  return (isWholeOffset(argument, quotes) && isHeldReference(argument)) || answersValue(argument, quotes);
}

/** Whether `text` writes LET or a drawing function's name other than as a call, as no fixed-row cell's column (`LET$1`): bound to something else there. */
export const namesDrawOrLet = (text: string, quotes: QuoteRule): boolean => runsOutsideFixedRowCells(NAME_NOT_CALLED, blankedWith(text, quotes)).length > 0;
