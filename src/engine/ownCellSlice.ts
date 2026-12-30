/**
 * A choosing call beside ':' passing a TAKE or DROP of a written reference that holds the formula's own cell, at
 * literal positions (`IF(RAND()<2,TAKE(A1:C2,1,1)):A3` in C1), is written as that slice once decided, so the decision
 * is drawn once, as a LET binding it is, and the slice meets its loop as the slice written there does. Pure: whether a
 * reference holds the own cell and which argument counts a function takes are injected.
 */

import { literalMember } from "./unionSliceMembers";
import { blankedLiterals } from "./percentOperator";
import { callsTakeTheirCounts } from "./plainDecision";

const SLICE_CALLS: ReadonlySet<string> = new Set(["TAKE", "DROP"]);
// A name parted from its bracket by spaces is no call (`IF (`), which the evaluator answers with an error of its own.
const SPACED_CALL = /[A-Za-z_][\w.]*\s+\(/;

/** What telling an own-cell slice apart asks of the workbook. */
export interface SliceReading {
  /** Whether a written reference holds the formula's own cell. */
  readonly reachesOwnCell: (reference: string) => boolean;
  /** Whether a function takes a count of arguments, by its handler's rules too (IFS in pairs). */
  readonly takesArguments: (name: string, count: number) => boolean;
}

/** Whether the choosing call `call` may be written as the slice it chose, `chosen`: an own-cell slice (`isOwnCellSlice`),
 *  chosen by a call every call of which touches its bracket and takes its count, so no error the call answers is lost. */
export function writesOwnCellSlice(call: string, chosen: string, reading: SliceReading): boolean {
  if (!isOwnCellSlice(chosen, reading)) return false;
  return !SPACED_CALL.test(blankedLiterals(call)) && callsTakeTheirCounts(call, reading.takesArguments);
}

/** Whether `chosen` is a TAKE or DROP, given a count of arguments it takes, of one written reference holding the own
 *  cell at literal positions. Any other text is not. */
export function isOwnCellSlice(chosen: string, reading: SliceReading): boolean {
  const member = literalMember(chosen);
  if (member === null || !SLICE_CALLS.has(member.name)) return false;
  return reading.takesArguments(member.name, member.count) && reading.reachesOwnCell(member.source);
}
