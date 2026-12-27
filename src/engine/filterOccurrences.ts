/**
 * The drawing references a call reads only when it needs them, found in a formula's text without evaluating it, so
 * each can be held unread (heldOccurrences.ts) and resolved, once, if the call reads it. Permitted, and nothing else:
 * - FILTER's if_empty in `FILTER(range,range<op>number,fallback)`, the include the same range compared with an
 *   unsigned number;
 * - XLOOKUP's if_not_found in `XLOOKUP(key,range,range,fallback[,mode[,mode]])`, the key written without a draw
 *   (`WRITTEN_KEY`) or a range of keys the call is lifted over, alone in its formula, and the modes whole numbers;
 * each range written on the grid of the formula's own sheet, the fallback a reference `isHeldReference`
 * (heldReferenceText.ts) permits; and the whole formula one of that call's forms around such calls. Pure.
 */

import { argumentStarts } from "./argumentStarts";
import { isGridReference, isHeldReference, referenceEnds } from "./heldReferenceText";
import { followsNameCharacter } from "./nameCharacters";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import type { Span } from "./heldDecisions";

const FILTER_CALL = /FILTER\(/gi;
const XLOOKUP_CALL = /XLOOKUP\(/gi;
const PLAIN_NUMBER = /^\d+(?:\.\d+)?$/;
const PLAIN_INTEGER = /^-?\d+$/;
const COMPARISON = /^(?:<=|>=|<>|[<>=])/;
// A key written as numbers, quoted text or cells, joined by arithmetic: deterministic, so the search draws nothing.
const KEY_TERM = String.raw`(?:\d+(?:\.\d+)?|"[^"]*"|\$?[A-Z]{1,3}\$?\d+)`;
const WRITTEN_KEY = new RegExp(String.raw`^${KEY_TERM}(?:\s*[-+*/]\s*${KEY_TERM})*$`, "i");
const FILTER_ARGUMENTS = 3;
const XLOOKUP_ARGUMENTS = { min: 4, max: 6 };
const XLOOKUP_FALLBACK = 3;
// A character no formula holds, so no name written in the formula reads as a held call's place.
const CALL_PLACE = "\u0000";
const TRAILING_DRAW = '&"|"&RAND()';
const placed = (forms: readonly string[]): Set<string> => new Set(forms.map((form) => form.replace(/@/g, CALL_PLACE)));
const withTrailingDraw = (forms: readonly string[]): string[] => [...forms, ...forms.map((form) => form + TRAILING_DRAW)];
// Other readers may read the held error otherwise, and a LET or LAMBDA around it may rebind its names. A range's error,
// read ahead where the range is written, stops a later draw or operand, and so does the error ROW reads ahead.
const FILTER_FORMS = placed(withTrailingDraw(["@", "ROWS(@)", "ABS(@+0)", "POWER(@,@)"]));
const FILTER_RANGE_FORMS = placed(["@", "ROWS(@)", "ABS(@+0)"]);
const XLOOKUP_READERS = ["@", '@&"X"', "ISREF(@)", "ISBLANK(@)", "ROWS(@)", "SUM(@)", "ABS(@+0)", "POWER(@,@)"];
const XLOOKUP_FORMS = placed([...withTrailingDraw(XLOOKUP_READERS), "ROW(@)"]);
// A lifted call's operand siblings are read ahead of it, so a lifted lookup is held only as the formula's one call.
const LIFTED_XLOOKUP_FORMS = placed([...withTrailingDraw(XLOOKUP_READERS.filter((form) => !form.includes("@,@"))), "ROW(@)"]);
const LOWER_ASCII = /[a-z]/g;
const LEADING_EQUALS = /^=/;

/** A call that reads one argument only when it needs it: how it is written, and which argument, if any, it may hold. */
interface HeldCall {
  readonly call: RegExp;
  readonly name: string;
  readonly fallbackOf: (args: readonly string[]) => number | null;
  readonly forms: ReadonlySet<string>;
  readonly rangeForms: ReadonlySet<string>;
  readonly lifts: (args: readonly string[]) => boolean;
  readonly liftedForms: ReadonlySet<string>;
}

/** `text` with its ASCII letters upper-cased and nothing else changed: Unicode folding turns `ſ` into `S`. */
const asciiUpperCase = (text: string): string => text.replace(LOWER_ASCII, (letter) => letter.toUpperCase());

/** Whether `stored`, a cell's formula as its author wrote it, is `evaluated` but for ASCII letter case. */
export const writtenAs = (stored: string, evaluated: string): boolean =>
  asciiUpperCase(stored.trim().replace(LEADING_EQUALS, "").trim()) === asciiUpperCase(evaluated.trim());

/** Whether `include` is `range` compared with an unsigned number. */
function comparesRange(include: string, range: string): boolean {
  if (!asciiUpperCase(include).startsWith(asciiUpperCase(range))) return false;
  const rest = include.slice(range.length).trim();
  const operator = COMPARISON.exec(rest)?.[0];
  return operator !== undefined && PLAIN_NUMBER.test(rest.slice(operator.length).trim());
}

/** FILTER's if_empty, where the call is `FILTER(range, range<op>number, fallback)`. */
function filterFallback(args: readonly string[]): number | null {
  const [range = "", include = "", fallback = ""] = args;
  const permitted = args.length === FILTER_ARGUMENTS && isGridReference(range, true) && comparesRange(include, range) && isHeldReference(fallback);
  return permitted ? FILTER_ARGUMENTS - 1 : null;
}

/** Whether an XLOOKUP's key is a written range of the grid, the call lifted over its cells. */
const liftsKey = (args: readonly string[]): boolean => isGridReference(args[0] ?? "", true);

/** XLOOKUP's if_not_found, where the call is `XLOOKUP(key, range, range, fallback[, mode[, mode]])`: the key written
 *  without a draw (`WRITTEN_KEY`) or a range of keys, the modes whole numbers. */
function xlookupFallback(args: readonly string[]): number | null {
  const [key = "", lookup = "", returned = "", fallback = "", ...modes] = args;
  const sized = args.length >= XLOOKUP_ARGUMENTS.min && args.length <= XLOOKUP_ARGUMENTS.max;
  const searched = (WRITTEN_KEY.test(key) || liftsKey(args)) && isGridReference(lookup, true) && isGridReference(returned, true);
  const permitted = sized && searched && isHeldReference(fallback) && modes.every((mode) => PLAIN_INTEGER.test(mode));
  return permitted ? XLOOKUP_FALLBACK : null;
}

const FILTER: HeldCall = {
  call: FILTER_CALL,
  name: "FILTER",
  fallbackOf: filterFallback,
  forms: FILTER_FORMS,
  rangeForms: FILTER_RANGE_FORMS,
  lifts: () => false,
  liftedForms: new Set(),
};
const XLOOKUP: HeldCall = {
  call: XLOOKUP_CALL,
  name: "XLOOKUP",
  fallbackOf: xlookupFallback,
  forms: XLOOKUP_FORMS,
  rangeForms: XLOOKUP_FORMS,
  lifts: liftsKey,
  liftedForms: LIFTED_XLOOKUP_FORMS,
};

/** The arguments of the call `call`, each without its spaces. */
const argumentsOf = (call: string): string[] => parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1)).map((arg) => arg.trim());

/** The `held` call starting at `start` of `formula` and the span of its held argument, when it is a permitted one; or null. */
function heldFallback(held: HeldCall, formula: string, blanked: string, start: number): { call: Span; fallback: Span; lifted: boolean } | null {
  const close = closingBracket(blanked, start + held.name.length);
  const call = close < 0 ? "" : formula.slice(start, close + 1);
  const starts = argumentStarts(call);
  const args = argumentsOf(call);
  const at = starts === null ? null : held.fallbackOf(args);
  if (at === null || starts?.length !== args.length) return null;
  const from = start + (starts[at] ?? 0);
  return { call: { start, end: close + 1 }, fallback: { start: from, end: from + (args[at] ?? "").length }, lifted: held.lifts(args) };
}

/** Whether `formula`, each of `calls` written as one place, is one of `forms`. */
function enclosesPermitted(forms: ReadonlySet<string>, formula: string, calls: readonly Span[]): boolean {
  const shape = withSpansWritten(formula, calls, () => CALL_PLACE).trim();
  return !formula.includes(CALL_PLACE) && forms.has(asciiUpperCase(shape));
}

/** The held arguments of `formula`'s permitted `held` calls, in the order written, where the whole formula is a
 *  permitted form around them; none otherwise. */
function occurrencesOf(held: HeldCall, formula: string): Span[] {
  const blanked = blankedLiterals(formula);
  const found = Array.from(blanked.matchAll(held.call), (match) => match.index)
    .filter((start) => !followsNameCharacter(blanked, start))
    .flatMap((start) => heldFallback(held, formula, blanked, start) ?? []);
  const fallbacks = found.map(({ fallback }) => fallback);
  const wholeCalls = fallbacks.every(({ start, end }) => referenceEnds(formula.slice(start, end)).length === 1);
  const calls = found.map(({ call }) => call);
  const forms = found.some(({ lifted }) => lifted) ? held.liftedForms : wholeCalls ? held.forms : held.rangeForms;
  return found.length > 0 && enclosesPermitted(forms, formula, calls) ? fallbacks : [];
}

/** The if_empty arguments of `formula`'s permitted FILTER calls, in the order written, where the whole formula is a
 *  permitted form around them; none otherwise. */
export const filterOccurrences = (formula: string): Span[] => occurrencesOf(FILTER, formula);

/** The arguments held in `formula`: its permitted FILTER calls' if_empty or its permitted XLOOKUP calls' if_not_found,
 *  in the order written, where the whole formula is a permitted form around them; none otherwise. */
export function heldOccurrences(formula: string): Span[] {
  const filters = occurrencesOf(FILTER, formula);
  return filters.length > 0 ? filters : occurrencesOf(XLOOKUP, formula);
}

/** `formula` with each of `spans` (in order, apart) written as what `write` answers for its text. */
export function withSpansWritten(formula: string, spans: readonly Span[], write: (text: string) => string): string {
  const pieces: string[] = [];
  const from = spans.reduce((at, { start, end }) => {
    pieces.push(formula.slice(at, start), write(formula.slice(start, end)));
    return end;
  }, 0);
  pieces.push(formula.slice(from));
  return pieces.join("");
}
