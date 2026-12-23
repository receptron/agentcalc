/**
 * XLOOKUP reads its if_not_found only when nothing matches. A cell's formula whose XLOOKUP surely finds its value, as
 * the sheet is written, has a drawing one-cell OFFSET written as that fallback replaced by the OFFSET's base before
 * anything reads ahead, so the unread fallback draws nothing. The find is decided from written values alone
 * (writtenLookup.ts), reading nothing calculated; any other formula is left as written. Pure: the rows are given.
 */

import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { namesPieceByPieceCall } from "./pieceByPieceCalls";
import { closingBrackets } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { besideRangeOperator } from "./rangeOperandValues";
import { codeUnits } from "./codeUnits";
import type { WrittenLookup } from "./writtenLookup";

const XLOOKUP_NAME = "XLOOKUP";
const XLOOKUP_ARGUMENTS_WITH_FALLBACK = 4;
const KEPT_DIGITS = 15;
const NAMES_OFFSET = /OFFSET\s*\(/i;
const NAMES_RAND = /\bRAND\s*\(/i;
const OFFSET_CALL = /^OFFSET\s*\(/i;
const NUMBER_LITERAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?$/i;
const ONE_UNQUALIFIED_CELL = /^\$?[A-Z]+\$?\d+$/i;
const DRAW = /\bRAND\s*\(\s*\)/i;
const DRAW_OR_NUMBER = /\bRAND\s*\(\s*\)|(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?/gi;
const ARITHMETIC_LEFT = /^[\s+\-*/^()]*$/;
// What ends a call's name: an operator, a separator, a bracket or a space; any other character belongs to the name.
const NAME_DELIMITERS = new Set([..." \t\r\n()+-*/^&=<>,;:{}%"]);

/** What the rewriting reads: the current sheet as written, for exact lookups. */
export interface FallbackReading {
  readonly lookup: WrittenLookup;
}

/** A top-level XLOOKUP call: where its name starts and where its bracket opens and closes. */
interface XlookupCall {
  readonly start: number;
  readonly open: number;
  readonly close: number;
}

/** The name written right before position `at` of literal-blanked text, "" for a group's bracket. */
function nameBefore(blanked: string, at: number): string {
  const start = { at };
  while (start.at > 0 && !NAME_DELIMITERS.has(blanked[start.at - 1] ?? " ")) start.at -= 1;
  return blanked.slice(start.at, at);
}

/** The XLOOKUP calls of literal-blanked text that stand in no call (grouping brackets aside) and in no array constant,
 *  in one pass: a count of the named calls and braces open at each position. */
function topLevelXlookups(blanked: string): XlookupCall[] {
  const closes = closingBrackets(blanked);
  const named: boolean[] = [];
  const depth = { enclosing: 0 };
  const found: XlookupCall[] = [];
  codeUnits(blanked).forEach((char, at) => {
    if (char === ")" || char === "}") depth.enclosing -= named.pop() === true ? 1 : 0;
    if (char === "{") named.push(true);
    if (char === "{") depth.enclosing += 1;
    if (char !== "(") return;
    const name = nameBefore(blanked, at);
    const close = closes[at] ?? -1;
    if (name.toUpperCase() === XLOOKUP_NAME && close !== -1 && depth.enclosing === 0) found.push({ start: at - name.length, open: at, close });
    named.push(name !== "");
    depth.enclosing += name === "" ? 0 : 1;
  });
  return found;
}

/** Whether a displacement is built of numbers, `+ - * / ^`, brackets and `RAND()` alone: no reference, no name. */
const isArithmeticOfDraws = (text: string): boolean => text !== "" && ARITHMETIC_LEFT.test(text.replace(DRAW_OR_NUMBER, ""));

/** The base of `text` when it is an OFFSET of one unqualified cell by displacements that draw (no height or width). */
function drawnOffsetBase(text: string): string | null {
  const open = text.indexOf("(");
  if (!OFFSET_CALL.test(text) || closingBrackets(blankedLiterals(text))[open] !== text.length - 1) return null;
  const [base = "", rows = "", cols = "", ...rest] = parseFunctionArgs(text.slice(open + 1, -1)).map((arg) => arg.trim());
  if (rest.length > 0 || !ONE_UNQUALIFIED_CELL.test(base) || !isArithmeticOfDraws(rows) || !isArithmeticOfDraws(cols)) return null;
  return DRAW.test(`${rows},${cols}`) ? base : null;
}

/** The number a lookup value written as a number of at most the digits the engine keeps, or as one cell holding one, is. */
function writtenLookupValue(text: string, reading: FallbackReading): number | null {
  const digits = text.replace(/E.*$/i, "").replace(/\D/g, "").length;
  if (NUMBER_LITERAL.test(text)) return digits <= KEPT_DIGITS ? Number(text) : null;
  return ONE_UNQUALIFIED_CELL.test(text) ? reading.lookup.numberAt(text) : null;
}

/** XLOOKUP's arguments with the fallback written as its base, when the lookup surely finds its value; else null. */
function withFallbackAsBase(args: string[], reading: FallbackReading): string[] | null {
  const [value = "", lookup = "", returned = "", fallback = ""] = args.map((arg) => arg.trim());
  if (args.length !== XLOOKUP_ARGUMENTS_WITH_FALLBACK || !isSoleReference(returned)) return null;
  const base = drawnOffsetBase(fallback);
  const lookupValue = base === null ? null : writtenLookupValue(value, reading);
  if (lookupValue === null || !reading.lookup.finds(lookupValue, lookup)) return null;
  return [...args.slice(0, XLOOKUP_ARGUMENTS_WITH_FALLBACK - 1), base ?? fallback];
}

/** The arguments the XLOOKUP `call` of `formula` is written with instead, when it stands beside no range operator and its
 *  fallback goes unread; else null. */
function rewrittenArguments(formula: string, call: XlookupCall, reading: FallbackReading): string | null {
  if (besideRangeOperator(formula, call.start, call.close + 1)) return null;
  return withFallbackAsBase(parseFunctionArgs(formula.slice(call.open + 1, call.close)), reading)?.join(",") ?? null;
}

/** `formula` with each call's arguments replaced by its rewriting, built once. */
function withArguments(formula: string, rewritings: readonly (readonly [XlookupCall, string])[]): string {
  const pieces: string[] = [];
  const end = rewritings.reduce((from, [call, args]) => {
    pieces.push(formula.slice(from, call.open + 1), args);
    return call.close;
  }, 0);
  pieces.push(formula.slice(end));
  return pieces.join("");
}

/** A cell's whole formula with each unread drawing fallback of a top-level XLOOKUP that surely finds its value written
 *  as its base; a formula naming a choosing call or LET is left as written, its pieces read in their turn. */
export function withUnreadFallbacksAsBase(formula: string, reading: FallbackReading): string {
  const blanked = blankedLiterals(formula);
  if (!NAMES_OFFSET.test(blanked) || !NAMES_RAND.test(blanked) || namesPieceByPieceCall(blanked)) return formula;
  const rewritings = topLevelXlookups(blanked).flatMap((call): (readonly [XlookupCall, string])[] => {
    const args = rewrittenArguments(formula, call, reading);
    return args === null ? [] : [[call, args]];
  });
  return rewritings.length === 0 ? formula : withArguments(formula, rewritings);
}
