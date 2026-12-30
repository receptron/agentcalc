/**
 * A choosing call beside ':' passing a TAKE or DROP of a written reference that holds the formula's own cell, at
 * literal positions (`IF(RAND()<2,TAKE(A1:C2,1,1)):A3` in C1), is written as that slice once decided, so the decision
 * is drawn once, as a LET binding it is, and the slice meets its loop as the slice written there does. Pure: whether a
 * reference holds the own cell and which argument counts a function takes are injected.
 */

import { literalMember } from "./unionSliceMembers";

const SLICE_CALLS: ReadonlySet<string> = new Set(["TAKE", "DROP"]);

/** What telling an own-cell slice apart asks of the workbook. */
export interface SliceReading {
  /** Whether a written reference holds the formula's own cell. */
  readonly reachesOwnCell: (reference: string) => boolean;
  readonly takesArguments: (name: string, count: number) => boolean;
}

/** Whether `chosen` is a TAKE or DROP, given a count of arguments it takes, of one written reference holding the own
 *  cell at literal positions. Any other text is not. */
export function isOwnCellSlice(chosen: string, reading: SliceReading): boolean {
  const member = literalMember(chosen);
  if (member === null || !SLICE_CALLS.has(member.name)) return false;
  return reading.takesArguments(member.name, member.count) && reading.reachesOwnCell(member.source);
}
