/**
 * The cell references an expression names outside some of its bracket groups. When a group fails, the references
 * left outside it are still read, as the same expression without the brackets reads them: a read is what finds a
 * circular reference, so redundant brackets must not hide one. Pure.
 */

import { findCellRefs } from "./expressionText";

/** Where a group stands in an expression: its `(` and `)`. */
export interface GroupSpan {
  readonly open: number;
  readonly close: number;
}

/** The references `expr` names outside every one of `groups`, left to right. */
export function referencesOutsideGroups(expr: string, groups: readonly GroupSpan[]): string[] {
  return findCellRefs(expr)
    .filter(({ start }) => !groups.some(({ open, close }) => start > open && start < close))
    .map(({ ref }) => ref);
}
