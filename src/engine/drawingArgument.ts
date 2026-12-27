/**
 * Whether a LAMBDA call binds an argument that draws (`RAND()`, `OFFSET(A1,RAND(),0)`) once, as LET binds a value, so
 * every use of its parameter reads the one draw. Permitted, and nothing else, so that the LET reads as the call with
 * the drawn value written in for its parameter:
 * - the argument calls a drawing function outside its literals, names nothing but cells, ranges, sheets and the calls
 *   it makes (`namesOnlyCells`), and is a drawing reference LET binds as its reference (`isHeldReference`) or answers a
 *   value and never a reference (`answersValue`);
 * - the body answers a number (`answersNumber`), so a caller summing it reads it alike, and uses the parameter only as
 *   an operand of a value operator (`inOperandPlaces`), so no function or reference operator reads it as a name;
 * - the formula binds no name LET or a drawing function's (`namesDrawOrLet`), which would rebind the LET written.
 * Pure: the caller says how its text's literals end.
 */

import { formulaTokens, nextSolidToken, type FormulaToken } from "./formulaTokens";
import { isHeldReference } from "./heldReferenceText";
import { stripOuterParens } from "./outerParens";
import type { QuoteRule } from "./stringLiterals";

const DRAWING_NAMES = String.raw`RAND|RANDBETWEEN|RANDARRAY|SAMPLE|LHS|RANDOM\.DRAW`;
const NAME_BEFORE = String.raw`(?<![\p{L}\p{N}_.\\])`;
// The calls that take the formula's next random numbers where they are written.
const DRAWING_CALL = new RegExp(String.raw`${NAME_BEFORE}(?:${DRAWING_NAMES})\s*\(`, "iu");
// LET or a drawing function's name written other than as a call: a name a LET or LAMBDA binds, or a function handed on.
const NAME_NOT_CALLED = new RegExp(String.raw`${NAME_BEFORE}(?:LET|${DRAWING_NAMES})(?![\p{L}\p{N}_.])(?!\s*\()`, "iu");
const VALUE_OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "%"]);
const ARITHMETIC_OPERATORS = new Set(["+", "-", "*", "/", "^", "%"]);
const NON_NUMBER_OPERATORS = new Set(["&", "=", "<", ">"]);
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

/** Whether literal-blanked `blanked` is one call, whole, of a function answering values. */
function callsForValue(blanked: string): boolean {
  const call = WHOLE_CALL.exec(blanked);
  if (call === null || !VALUE_CALLS.has((call[1] ?? "").toUpperCase())) return false;
  const open = call[0].length - 1;
  return depthsAfter(blanked).findIndex((depth, at) => depth === 0 && at > open) === blanked.length - 1;
}

/** `text` blanked and stripped of its outer brackets. */
const blankedWhole = (text: string, quotes: QuoteRule): string => blankedWith(stripOuterParens(text.trim(), quotes).trim(), quotes);

/** Whether `text` answers a value and never a reference: a value operator outside its brackets, or one call of a
 *  function answering values. */
export function answersValue(text: string, quotes: QuoteRule): boolean {
  const blanked = blankedWhole(text, quotes);
  return outsideBrackets(blanked).some((char) => VALUE_OPERATORS.has(char)) || callsForValue(blanked);
}

/** Whether `text` answers a number: an arithmetic operator outside its brackets and no `&` or comparison there. */
export function answersNumber(text: string, quotes: QuoteRule): boolean {
  const outside = outsideBrackets(blankedWhole(text, quotes));
  return outside.some((char) => ARITHMETIC_OPERATORS.has(char)) && !outside.some((char) => NON_NUMBER_OPERATORS.has(char));
}

/** Whether `token`, a word, names a cell, a column beside `:`, a sheet, a logical or a call rather than a name. */
function isCellOrCall(tokens: readonly FormulaToken[], index: number): boolean {
  const word = tokens[index]?.text ?? "";
  const after = nextSolidToken(tokens, index)?.text ?? "";
  const before = tokens.slice(0, index).findLast((token) => token.text.trim() !== "")?.text ?? "";
  const besideColon = after === ":" || before === ":";
  return after === "(" || after === "!" || word.endsWith("!") || CELL_WORD.test(word) || LOGICAL_WORD.test(word) || (besideColon && COLUMN_WORD.test(word));
}

/** Whether `text` names nothing but cells, ranges, sheets, logicals and the functions it calls: no name a scope binds. */
export function namesOnlyCells(text: string, quotes: QuoteRule): boolean {
  const tokens = formulaTokens(blankedWith(text, quotes));
  return tokens.every((token, index) => token.kind !== "word" || isCellOrCall(tokens, index));
}

/** The first character of `blanked` past spaces from `at`, stepping by `step`, or "" at an end, and where it is. */
function solidFrom(blanked: string, at: number, step: 1 | -1): { char: string; at: number } {
  const cursor = { at: at + step };
  while (cursor.at >= 0 && cursor.at < blanked.length && (blanked[cursor.at] ?? "").trim() === "") cursor.at += step;
  return { char: blanked[cursor.at] ?? "", at: cursor.at };
}

/** Whether the bracket at `at` in `blanked` groups an operand: a value operator or an end beyond it, not a call's name. */
function groupsOperand(blanked: string, at: number, step: 1 | -1): boolean {
  const beyond = solidFrom(blanked, at, step).char;
  return beyond === "" || VALUE_OPERATORS.has(beyond);
}

/** Whether the mark at `at` in `blanked` sits as an operand: beside value operators, ends or grouping brackets. */
function isOperandAt(blanked: string, at: number): boolean {
  const before = solidFrom(blanked, at, -1);
  const after = solidFrom(blanked, at, 1);
  const beforeFits = before.char === "" || VALUE_OPERATORS.has(before.char) || (before.char === "(" && groupsOperand(blanked, before.at, -1));
  const afterFits = after.char === "" || VALUE_OPERATORS.has(after.char) || (after.char === ")" && groupsOperand(blanked, after.at, 1));
  return beforeFits && afterFits;
}

/** Whether every `mark` written in `marked` sits as an operand of a value operator. */
export function inOperandPlaces(marked: string, mark: string, quotes: QuoteRule): boolean {
  const blanked = blankedWhole(marked, quotes);
  return Array.from(blanked).every((char, at) => char !== mark || isOperandAt(blanked, at));
}

/** Whether a LAMBDA call binds its argument `text` once, as LET binds it. */
export function bindsDrawOnce(text: string, quotes: QuoteRule): boolean {
  const argument = stripOuterParens(text.trim(), quotes).trim();
  if (!DRAWING_CALL.test(blankedWith(argument, quotes)) || !namesOnlyCells(argument, quotes)) return false;
  return isHeldReference(argument) || answersValue(argument, quotes);
}

/** Whether `text` writes LET or a drawing function's name other than as a call: bound to something else there. */
export const namesDrawOrLet = (text: string, quotes: QuoteRule): boolean => NAME_NOT_CALLED.test(blankedWith(text, quotes));
