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

import { isOnExcelGrid } from "./excelGrid";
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
// A LET or LAMBDA, the engine's forms of them too: a scope that may bind a name an argument moved out of it reads.
const BINDING_WORD = new RegExp(String.raw`${NAME_BEFORE}(?:LET|LAMBDA)(?![\p{L}\p{N}_])`, "iu");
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

/** Whether the `+` at `at` of `chars` is a sign, which keeps a logical, a text or a reference as it is. */
const isUnaryPlus = (chars: readonly string[], at: number): boolean => {
  const before = chars.slice(0, at).findLast((char) => char.trim() !== "") ?? "";
  return chars[at] === "+" && (before === "" || before === "(" || before === "," || VALUE_OPERATORS.has(before));
};

/** Whether `text` answers a number: an arithmetic operator other than a leading `+` outside its brackets, and no `&` or
 *  comparison there. */
export function answersNumber(text: string, quotes: QuoteRule): boolean {
  const chars = Array.from(blankedWhole(text, quotes));
  const depths = depthsAfter(chars.join(""));
  const outside = chars.flatMap((char, at) => (depths[at] === 0 && !isUnaryPlus(chars, at) ? [char] : []));
  return outside.some((char) => ARITHMETIC_OPERATORS.has(char)) && !outside.some((char) => NON_NUMBER_OPERATORS.has(char));
}

/** Whether `text` writes a LET or a LAMBDA outside its literals. */
export const bindsNames = (text: string, quotes: QuoteRule): boolean => BINDING_WORD.test(blankedWith(text, quotes));

/** Whether `token`, a word, names a cell, a column beside `:`, a sheet, a logical or a call rather than a name. */
function isCellOrCall(tokens: readonly FormulaToken[], index: number): boolean {
  const word = tokens[index]?.text ?? "";
  const after = nextSolidToken(tokens, index)?.text ?? "";
  const before = tokens.slice(0, index).findLast((token) => token.text.trim() !== "")?.text ?? "";
  const besideColon = after === ":" || before === ":";
  const onGrid = isOnExcelGrid(word.replace(/!$/, ""));
  const isCell = onGrid && (CELL_WORD.test(word) || (besideColon && COLUMN_WORD.test(word)));
  return after === "(" || after === "!" || word.endsWith("!") || isCell || LOGICAL_WORD.test(word);
}

/** Whether `text` names nothing but cells, ranges, sheets, logicals and the functions it calls: no name a scope binds. */
export function namesOnlyCells(text: string, quotes: QuoteRule): boolean {
  const tokens = formulaTokens(blankedWith(text, quotes));
  return tokens.every((token, index) => token.kind !== "word" || isCellOrCall(tokens, index));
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

/** Whether `text` from `from` to `to` (UTF-16 offsets) sits in it as an operand of a value operator, or is all of it. */
export const inOperandSpan = (text: string, from: number, to: number, quotes: QuoteRule): boolean =>
  isOperandSpan(blankedWith(text, quotes).split(""), from, to);

/** Whether `text` calls a drawing function outside its literals. */
export const callsDraw = (text: string, quotes: QuoteRule): boolean => DRAWING_CALL.test(blankedWith(text, quotes));

/** Whether a LAMBDA call binds its argument `text` once, as LET binds it. */
export function bindsDrawOnce(text: string, quotes: QuoteRule): boolean {
  const argument = stripOuterParens(text.trim(), quotes).trim();
  if (!callsDraw(argument, quotes) || !namesOnlyCells(argument, quotes)) return false;
  return isHeldReference(argument) || answersValue(argument, quotes);
}

/** Whether `text` writes LET or a drawing function's name other than as a call: bound to something else there. */
export const namesDrawOrLet = (text: string, quotes: QuoteRule): boolean => NAME_NOT_CALLED.test(blankedWith(text, quotes));
