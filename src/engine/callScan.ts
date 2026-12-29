/**
 * Progress of the evaluator's scan for calls in a formula.
 *
 * Each step either reads one character, skips a string literal or a name not called, or writes a call as
 * its answer and resumes after it, so the text still to read always shrinks and the scan ends without a step count.
 * A fixed count left any call starting past it unevaluated, read later as an unknown name (#NAME?).
 */

import { FUNCTION_NAME_SOURCE, nameStartBefore } from "./functionName";

// Sticky, so a name is read where the scan stands, never on a copy of the rest of the formula.
const NAME_AT = new RegExp(FUNCTION_NAME_SOURCE, "iy");

/** The function name spelled at `at` of `text`, read as far as it goes, and the index just past it; null when none starts there. */
export function nameAt(text: string, at: number): { name: string; end: number } | null {
  NAME_AT.lastIndex = at;
  const name = NAME_AT.exec(text)?.[0];
  return name === undefined ? null : { name, end: at + name.length };
}

/** What the scan finds at an index: a call of a callable name, a called name written inside a longer one (which the
 *  caller reports as unknown), or the index to read on from. */
export type CallFound = { call: string } | { insideName: string } | { next: number };

/** What the scan finds at `at` of `text`, outside any string literal. */
export function callFoundAt(text: string, at: number, isCallable: (name: string) => boolean): CallFound {
  const written = nameAt(text, at);
  const calledName = written !== null && text[written.end] === "(" ? written.name : undefined;
  if (calledName !== undefined && written !== null) {
    const nameStart = nameStartBefore(text, at);
    if (nameStart < at) return { insideName: text.slice(nameStart, written.end) };
    if (isCallable(calledName)) return { call: calledName };
  }
  // No call starts inside a name with no "(" after it: every name starting within it ends where it does.
  return { next: written !== null && calledName === undefined ? written.end : at + 1 };
}

/** The formula as rewritten so far and the index the scan has read up to. */
export interface ScanPoint {
  text: string;
  at: number;
}

/** How much of the formula the scan has yet to read. */
export const unreadLength = (point: ScanPoint): number => Math.max(0, point.text.length - point.at);

/** `point`, once it has less left to read than `last`; a step that read nothing would never end. */
export function advancedScan(last: ScanPoint | undefined, point: ScanPoint): ScanPoint {
  if (last !== undefined && unreadLength(point) >= unreadLength(last)) {
    throw new Error(`Call scan made no progress at ${point.at} of ${point.text.length}`);
  }
  return point;
}
