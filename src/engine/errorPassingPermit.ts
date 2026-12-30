// Where an IFERROR, IFNA or LET beside `:` may pass a reference whose cells hold an error (passedReference.ts
// `passesErrors`), decided once from the cell's own formula as written.

import { callsBack, rangeOperatorsBesideCalls, writesDrawingName, writesOnlyPlainNames } from "./chosenRangeChainReaders";
import { CHAIN_NAMES } from "./chainNames";

/** Whether `around`, the cell's formula with the call written as one cell, permits passing a reference holding an
 *  error: null where the range is not the whole formula or a whole argument of a plain reader held by no other call
 *  (plainDecision.ts `endsBesideOneCell`), since a choice, a lift or another reader around it may already read the
 *  argument as one value. It must write no other range operator beside a call, so the cell holds one such end and
 *  every reading of the formula decides alike. Else it must draw, sample, read the clock and call back nothing, and write no name but a
 *  built-in it calls (a database function not among them), a cell, a number or a logical: a defined name is refused. */
export const passesErrorsAround = (around: string | null): boolean =>
  around !== null && rangeOperatorsBesideCalls(around) === 0 && !writesDrawingName(around) && !callsBack(around) && writesOnlyPlainNames(around, CHAIN_NAMES);
