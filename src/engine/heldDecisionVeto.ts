/** Whether the cell being calculated may hold drawn decisions: not one whose formula, as written, may fail on a
 *  missing sheet ahead of a draw, which keeps main's reading in every part of it, LET bindings included unless its
 *  only such mention is an INDIRECT of a literal reference (literalIndirectPermit.ts), where a catcher or a choice of
 *  references a LET binds may hold its decision. A cell calculated on the way
 *  has its own answer. */

import { enterCellHandings, leaveCellHandings, type Handings } from "./handedArgumentsKept";
import { catchUntold } from "./untoldCatchScope";

const cell = { holds: true, letHolds: false };

/** The settings of the cell enclosing the one entered, for `leaveCellScope` to restore. */
export interface CellScope {
  readonly holds: boolean;
  readonly letHolds: boolean;
  readonly catches: boolean;
  readonly handings: Handings;
}

/** Enters a cell with decisions held in it only where `holds`, in its LET bindings also where `letHolds`, missing sheets caught only where `catches`
 *  (untoldCatchScope.ts) and handings of its own (handedArgumentsKept.ts); entered and left in the cell's own frame,
 *  as a wrapper's frames would repeat for every cell a chain of cells reads. */
export function enterCellScope(holds: boolean, catches: boolean, letHolds = false): CellScope {
  const enclosing: CellScope = { holds: cell.holds, letHolds: cell.letHolds, catches: catchUntold(catches), handings: enterCellHandings() };
  cell.holds = holds;
  cell.letHolds = letHolds;
  return enclosing;
}

/** Restores the enclosing cell's settings `enterCellScope` answered. */
export function leaveCellScope(enclosing: CellScope): void {
  cell.holds = enclosing.holds;
  cell.letHolds = enclosing.letHolds;
  catchUntold(enclosing.catches);
  leaveCellHandings(enclosing.handings);
}

/** Whether a decision may be held here. */
export const mayHoldDecisions = (): boolean => cell.holds;

/** Whether a decision may be held in a LET binding here. */
export const mayHoldLetDecisions = (): boolean => cell.holds || cell.letHolds;
