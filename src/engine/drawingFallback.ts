/**
 * XLOOKUP reads its if_not_found only when nothing matches. A formula holding an XLOOKUP that surely finds its value,
 * as the sheet is written, has a drawing one-cell OFFSET written as that fallback replaced by the OFFSET's base before
 * anything reads ahead, so the unread fallback draws nothing: a cell's formula, and each part of it evaluated on its
 * own (a call's argument, a chosen branch). The find is decided from written values alone (writtenLookup.ts), reading
 * nothing calculated; any other formula is left as written. Pure: the rows are given.
 */

import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { mentionsPieceByPieceName } from "./pieceByPieceCalls";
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
const UNSIGNED_NUMBER_LITERAL = /^(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i;
const SMALLEST_NORMAL = 2 ** -1022;
// Excel's own limit on nesting; deeper brackets may exhaust the evaluator's stack, so such a formula keeps its path.
export const MAX_BRACKET_DEPTH = 64;
// A longer fallback may hold operator chains whose evaluation on main exhausts the stack; such a fallback keeps its path.
const MAX_FALLBACK_LENGTH = 128;
const ONE_UNQUALIFIED_CELL = /^\$?[A-Z]+\$?\d+$/i;
const DRAW = /\bRAND\s*\(\s*\)/i;
const DRAW_OR_NUMBER = /\bRAND\s*\(\s*\)|(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?/gi;
const ARITHMETIC_LEFT = /^[\s+\-*/^()]*$/;
// An opening bracket groups only at the start or where the last character before it, spaces aside, is one of these;
// after anything else (a name, a reference, a closing bracket) it may call a value, so it counts as a call.
const GROUP_OPENERS = new Set([..."(+-*/^&=<>,;"]);
const CALL_THROUGH_A_VALUE = /\)\s*\(/;
// The evaluator dispatches some calls by patterns that stop at a line break, so a formula holding one keeps its path.
const LINE_BREAK = /[\r\n\u2028\u2029]/;
// Square brackets hold structured or external references whose contents the bracket scan cannot read.
const SQUARE_BRACKET = /[[\]]/;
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

/** Which XLOOKUPs a rewriting takes: those standing in no call of the text, or any outside an array constant. */
export type XlookupReach = "standing alone" | "anywhere";

/** Whether the bracket at `at` of literal-blanked text is a group's, from what is written before it. */
function opensGroup(blanked: string, at: number): boolean {
  const before = blanked.slice(0, at).trimEnd();
  return before === "" || GROUP_OPENERS.has(before[before.length - 1] ?? "");
}

/** A bracket open in the scan: which kind, and whether it holds what is inside as a call does. */
interface OpenBracket {
  readonly opener: "(" | "{";
  readonly isCall: boolean;
}

/** The scan's state: the brackets open, how many are calls and how many braces, whether every one so far closed by its
 *  own kind, and the deepest nesting. */
interface BracketScan {
  readonly open: OpenBracket[];
  calls: number;
  braces: number;
  matched: boolean;
  deepest: number;
}

/** Opens a bracket in the scan. */
function openBracket(scan: BracketScan, bracket: OpenBracket): void {
  scan.open.push(bracket);
  scan.calls += bracket.isCall ? 1 : 0;
  scan.braces += bracket.opener === "{" ? 1 : 0;
  scan.deepest = Math.max(scan.deepest, scan.open.length);
}

/** Closes the innermost bracket, marking the scan unmatched when it is of another kind or none is open. */
function closeBracket(scan: BracketScan, opener: OpenBracket["opener"]): void {
  const closed = scan.open.pop();
  scan.matched &&= closed?.opener === opener;
  scan.calls -= closed?.isCall === true ? 1 : 0;
  scan.braces -= closed?.opener === "{" ? 1 : 0;
}

/** The XLOOKUP calls of literal-blanked text within `reach`, in one pass, outer before inner; whether a bracket is a
 *  call's is read only for XLOOKUPs standing alone, as it costs a look back. */
function xlookupCalls(blanked: string, reach: XlookupReach): XlookupCall[] {
  const closes = closingBrackets(blanked);
  const scan: BracketScan = { open: [], calls: 0, braces: 0, matched: true, deepest: 0 };
  const found: XlookupCall[] = [];
  codeUnits(blanked).forEach((char, at) => {
    if (char === ")" || char === "}") closeBracket(scan, char === ")" ? "(" : "{");
    if (char === "{") openBracket(scan, { opener: "{", isCall: false });
    if (char !== "(") return;
    const name = nameBefore(blanked, at);
    const close = closes[at] ?? -1;
    const within = scan.braces === 0 && (reach === "anywhere" || scan.calls === 0);
    if (name.toUpperCase() === XLOOKUP_NAME && close !== -1 && within) found.push({ start: at - name.length, open: at, close });
    openBracket(scan, { opener: "(", isCall: reach === "standing alone" && (name !== "" || !opensGroup(blanked, at)) });
  });
  return scan.matched && scan.open.length === 0 && scan.deepest <= MAX_BRACKET_DEPTH ? found : [];
}

/** Whether a displacement is built of numbers, `+ - * / ^`, brackets and `RAND()` alone: no reference, no name. */
const isArithmeticOfDraws = (text: string): boolean => text !== "" && ARITHMETIC_LEFT.test(text.replace(DRAW_OR_NUMBER, ""));

/** The base of `text` when it is an OFFSET of one unqualified cell by displacements that draw (no height or width). */
function drawnOffsetBase(text: string): string | null {
  const open = text.indexOf("(");
  if (text.length > MAX_FALLBACK_LENGTH || !OFFSET_CALL.test(text) || closingBrackets(blankedLiterals(text))[open] !== text.length - 1) return null;
  const [base = "", rows = "", cols = "", ...rest] = parseFunctionArgs(text.slice(open + 1, -1)).map((arg) => arg.trim());
  if (rest.length > 0 || !ONE_UNQUALIFIED_CELL.test(base) || !isArithmeticOfDraws(rows) || !isArithmeticOfDraws(cols)) return null;
  return DRAW.test(`${rows},${cols}`) ? base : null;
}

/** The number a lookup value written as an unsigned number of at most the digits the engine keeps, or as one cell
 *  holding one, is; a subnormal one is not taken, as the engine's arithmetic may not keep it. */
function writtenLookupValue(text: string, reading: FallbackReading): number | null {
  const digits = text.replace(/E.*$/i, "").replace(/\D/g, "").length;
  const literal = UNSIGNED_NUMBER_LITERAL.test(text) && digits <= KEPT_DIGITS ? Number(text) : null;
  const value = ONE_UNQUALIFIED_CELL.test(text) ? reading.lookup.numberAt(text) : literal;
  return value !== null && (value === 0 || Math.abs(value) >= SMALLEST_NORMAL) ? value : null;
}

/** The base XLOOKUP's fallback is written as, when the lookup surely finds its value; else null. */
function unreadFallbackBase(args: string[], reading: FallbackReading): string | null {
  const [value = "", lookup = "", returned = "", fallback = ""] = args.map((arg) => arg.trim());
  if (args.length !== XLOOKUP_ARGUMENTS_WITH_FALLBACK || !isSoleReference(returned)) return null;
  const base = drawnOffsetBase(fallback);
  const lookupValue = base === null ? null : writtenLookupValue(value, reading);
  return lookupValue !== null && reading.lookup.finds(lookupValue, lookup) ? base : null;
}

/** The XLOOKUP `call`'s argument text with only its fallback's own text written as the base, everything around it kept,
 *  when it stands beside no range operator and its fallback goes unread; else null. */
function rewrittenArguments(formula: string, call: XlookupCall, reading: FallbackReading): string | null {
  if (besideRangeOperator(formula, call.start, call.close + 1)) return null;
  const inner = formula.slice(call.open + 1, call.close);
  const args = parseFunctionArgs(inner);
  const base = unreadFallbackBase(args, reading);
  const fallback = (args[args.length - 1] ?? "").trim();
  const kept = inner.trimEnd();
  if (base === null || fallback === "" || !kept.endsWith(fallback)) return null;
  return `${kept.slice(0, kept.length - fallback.length)}${base}${inner.slice(kept.length)}`;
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

/** `formula` with each unread drawing fallback of an XLOOKUP within `reach` that surely finds its value written as its
 *  base; a formula spelling a choosing call's or LET's name, calling a bracketed value or breaking a line is left as
 *  written, its parts read when each is evaluated on its own. */
export function withUnreadFallbacksAsBase(formula: string, reading: FallbackReading, reach: XlookupReach): string {
  const blanked = blankedLiterals(formula);
  if (!NAMES_OFFSET.test(blanked) || !NAMES_RAND.test(blanked) || LINE_BREAK.test(formula)) return formula;
  if (SQUARE_BRACKET.test(blanked) || CALL_THROUGH_A_VALUE.test(blanked) || mentionsPieceByPieceName(blanked)) return formula;
  const rewritings = xlookupCalls(blanked, reach).flatMap((call): (readonly [XlookupCall, string])[] => {
    const args = rewrittenArguments(formula, call, reading);
    return args === null ? [] : [[call, args]];
  });
  return rewritings.length === 0 ? formula : withArguments(formula, rewritings);
}
