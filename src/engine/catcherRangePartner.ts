/**
 * A chain of ranges whose ends are catchers written as calls and plain cells (`IFERROR(RAND()/0,A1):IFNA(B1,A2)`).
 * Each end alone is read ahead only where nothing else in the formula answers anew, so where one end draws, each kept
 * the others from being read ahead. Permitted here, and nothing else: a catcher is checked with the catchers ending
 * the chain after it held as well (up to one the caller refuses), and once a choosing call is replaced by its cell, the next catcher in its chain is
 * read ahead on that text, so each draws in its written order. Pure: the bracket scan is the text's own.
 */

import { closingBracket } from "./referenceCalls";

/** A call by position: where its name starts and where its bracket closes. */
export interface CallSpan {
  readonly start: number;
  readonly close: number;
}

// The bracket touches the name: `IFERROR (` is no call, as resolveChoiceRanges reads it.
const CATCHER = /^(?:IFERROR|IFNA)\(/i;
const RANGE_STEP = /^\s*:\s*/;
// A cell written on this sheet and nothing glued to it: no call, sheet, name or spill.
const PLAIN_CELL = /^\$?[A-Z]{1,3}\$?\d+(?![\w.(!#])/i;

/** The name and bracket `text` starts with where it is an IFERROR or IFNA call, its bracket touching its name; else null. */
export const catcherOpening = (text: string): string | null => CATCHER.exec(text)?.[0] ?? null;

/** Whether `call` is an IFERROR or IFNA call, its bracket touching its name. */
export const isCatcherCall = (call: string): boolean => catcherOpening(call) !== null;

/** The next catcher whose call ends the chain of ranges the call closing at `close` of `blanked` (literals blanked)
 *  is in, only plain cells between; null for none. */
export function rightCatcher(blanked: string, close: number): CallSpan | null {
  const step = RANGE_STEP.exec(blanked.slice(close + 1));
  if (step === null) return null;
  const at = close + 1 + step[0].length;
  const cell = PLAIN_CELL.exec(blanked.slice(at));
  if (cell !== null) return rightCatcher(blanked, at + cell[0].length - 1);
  const opening = CATCHER.exec(blanked.slice(at));
  const end = opening === null ? -1 : closingBracket(blanked, at + opening[0].length - 1);
  return end < 0 ? null : { start: at, close: end };
}

/** The catchers ending the chain of ranges after the call closing at `close` of `blanked` (literals blanked), only
 *  plain cells between, in order, up to the first that `mayHold` refuses. */
export function laterCatchers(blanked: string, close: number, mayHold: (span: CallSpan) => boolean): CallSpan[] {
  const next = rightCatcher(blanked, close);
  return next === null || !mayHold(next) ? [] : [next, ...laterCatchers(blanked, next.close, mayHold)];
}

/** `text` with the call `call` and each of the later calls `later` (in order, apart) written as `held`. */
export function heldAround(text: string, call: CallSpan, later: readonly CallSpan[], held: string): string {
  const pieces = [text.slice(0, call.start), held];
  const from = later.reduce((at, span) => {
    pieces.push(text.slice(at, span.start), held);
    return span.close + 1;
  }, call.close + 1);
  pieces.push(text.slice(from));
  return pieces.join("");
}

/** Where the call that started at `start` of `before` starts in `after`, a rewrite that kept all of `before` from
 *  `start` on as its end; null where it did not. */
export function keptStart(before: string, after: string, start: number): number | null {
  const kept = before.slice(start);
  return after.endsWith(kept) ? after.length - kept.length : null;
}
