// Where an IFERROR, IFNA or LET beside `:` may pass a reference whose cells hold an error (passedReference.ts
// `passesErrors`), decided once from the cell's own formula as written.

import { callsBack, rangeOperatorsBesideCalls, writesDrawingName, writesOnlyPlainNames } from "./chosenRangeChainReaders";
import { CHAIN_NAMES } from "./chainNames";
import { writesWholeReference } from "./wholeReferences";

/** Whether `around`, the cell's formula with the call written as one cell, permits passing a reference holding an
 *  error: null where the range is not the whole formula or a whole argument of a plain reader held by no other call
 *  (plainDecision.ts `endsBesideOneCell`), since a choice, a lift or another reader around it may already read the
 *  argument as one value. It must write no other range operator beside a call, so the cell holds one such end and
 *  every reading of the formula decides alike. Else it must draw, sample, read the clock and call back nothing, and write no name but a
 *  built-in it calls (a database function not among them), a cell, a number or a logical: a defined name is refused.
 *  `cellFormula`, the cell's own formula as written ("" where unknown, refused), must write no whole row or column:
 *  the evaluator bounds one by probing the sheet before the call is read. */
export const passesErrorsAround = (around: string | null, cellFormula: string): boolean =>
  around !== null &&
  cellFormula !== "" &&
  !writesWholeReference(cellFormula) &&
  rangeOperatorsBesideCalls(around) === 0 &&
  !writesDrawingName(around) &&
  !callsBack(around) &&
  writesOnlyPlainNames(around, CHAIN_NAMES);

/** For a catcher whose range is a first argument always read (decidingRangeEnd.ts), replaced out of the choosing call
 *  holding it: `passesErrorsAround`, and `cellFormula`, the catcher included, writes only plain names (so no `$` or quoted
 *  sheet), calls nothing back and writes no name that answers anew (`writesDrawingName`): a drawn decision is held and
 *  decided apart from the cell's formula (heldDecisions.ts), where this permit cannot see it. */
export const passesDecidingErrorsAround = (around: string, cellFormula: string): boolean =>
  passesErrorsAround(around, cellFormula) && !writesDrawingName(cellFormula) && !callsBack(cellFormula) && writesOnlyPlainNames(cellFormula, CHAIN_NAMES);
