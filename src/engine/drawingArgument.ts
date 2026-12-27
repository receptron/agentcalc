/**
 * Whether a LAMBDA call binds an argument that draws (`RAND()`, `OFFSET(A1,RAND(),0)`) once, as LET binds a value, so
 * every use of its parameter reads the one draw. Permitted, and nothing else:
 * - the argument calls a drawing function outside its literals, and is a drawing reference LET binds as its reference
 *   (`isHeldReference`) or answers a value and never a reference (`answersValue`);
 * - the body answers a value, since the caller reads a LET's answer as a value;
 * - the formula binds no name LET or a drawing function's, which would rebind the LET written or a draw read.
 * Pure: the caller says how its text's literals end.
 */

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
// Calls answering a value or a table, never a reference.
const VALUE_CALLS = new Set(
  ["RAND", "RANDBETWEEN", "RANDARRAY", "SAMPLE", "LHS", "RANDOM.DRAW", "FILTER", "SORT", "SORTBY", "UNIQUE", "SEQUENCE", "TEXT", "VALUE"].concat(
    ["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "COUNTA", "PRODUCT", "ROUND", "ABS", "INT", "MOD", "ROWS", "COLUMNS", "ROW", "COLUMN"],
    ["ISREF", "ISBLANK", "ISNUMBER", "ISTEXT", "ISERROR", "ISOMITTED", "N", "LEN", "AND", "OR", "NOT"],
  ),
);
const WHOLE_CALL = /^([A-Z][A-Z0-9.]*)\s*\(/i;
const LET_CALL = /^LET\s*\(/i;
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

/** Whether literal-blanked `blanked` holds a value operator outside its brackets. */
function operatesOnValues(blanked: string): boolean {
  const depths = depthsAfter(blanked);
  return Array.from(blanked).some((char, at) => depths[at] === 0 && VALUE_OPERATORS.has(char));
}

/** Whether literal-blanked `blanked` is one call, whole, of a function answering values. */
function callsForValue(blanked: string): boolean {
  const call = WHOLE_CALL.exec(blanked);
  if (call === null || !VALUE_CALLS.has((call[1] ?? "").toUpperCase())) return false;
  const open = call[0].length - 1;
  return depthsAfter(blanked).findIndex((depth, at) => depth === 0 && at > open) === blanked.length - 1;
}

/** The calculation of the LET `blanked` is whole, or null for any other text. */
function letCalculation(blanked: string): string | null {
  const call = LET_CALL.exec(blanked);
  if (call === null) return null;
  const depths = depthsAfter(blanked);
  const open = call[0].length - 1;
  if (depths.findIndex((depth, at) => depth === 0 && at > open) !== blanked.length - 1) return null;
  const lastComma = Array.from(blanked).findLastIndex((char, at) => char === "," && depths[at] === 1);
  return lastComma < 0 ? null : blanked.slice(lastComma + 1, -1);
}

/** Whether `text` answers a value and never a reference: a value operator outside its brackets, one call of a
 *  function answering values, or a LET whose calculation does. */
export function answersValue(text: string, quotes: QuoteRule): boolean {
  const blanked = blankedWith(stripOuterParens(text.trim(), quotes).trim(), quotes);
  const calculation = letCalculation(blanked);
  return operatesOnValues(blanked) || callsForValue(blanked) || (calculation !== null && answersValue(calculation, quotes));
}

/** Whether a LAMBDA call binds its argument `text` once, as LET binds it. */
export function bindsDrawOnce(text: string, quotes: QuoteRule): boolean {
  const argument = stripOuterParens(text.trim(), quotes).trim();
  if (!DRAWING_CALL.test(blankedWith(argument, quotes))) return false;
  return isHeldReference(argument) || answersValue(argument, quotes);
}

/** Whether `text` writes LET or a drawing function's name other than as a call: bound to something else there. */
export const namesDrawOrLet = (text: string, quotes: QuoteRule): boolean => NAME_NOT_CALLED.test(blankedWith(text, quotes));
