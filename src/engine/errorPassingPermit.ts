// Where an IFERROR, IFNA or LET beside `:` may pass a reference whose cells hold an error (passedReference.ts
// `passesErrors`), decided once from the cell's own formula as written.

import { callsBack, rangeOperatorsBesideCalls, writesDrawingName, writesOnlyPlainNames } from "./chosenRangeChainReaders";
import { CHAIN_NAMES } from "./chainNames";
import { writesWholeReference } from "./wholeReferences";
import { callsTakeTheirCounts } from "./plainDecision";
import { blankedLiterals } from "./percentOperator";

// A name spaced from its bracket, which the evaluator reads as no call though a choice's reading takes it for one.
const SPACED_BRACKET = /[\w.]\s+\(/;
const ARGUMENTS_PER_BINDING = 2;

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

/** Whether a LET takes `count` arguments by its pairs: its registered bounds admit an even count its handler refuses. */
const pairsLetArguments = (name: string, count: number): boolean => name !== "LET" || count % ARGUMENTS_PER_BINDING === 1;

/** Whether a LET deciding a call beside `:`, `call` as the cell's formula writes it, may pass the cell it is decided to
 *  answer though that cell holds an error (passedReference.ts `passesDecidedErrors`), where `passesErrorsAround` holds:
 *  it writes no name spaced from its bracket and gives every call a count it takes (`takesArguments`, a LET's in pairs
 *  besides), so neither the LET nor a call in it fails by its writing with an error the decided cell's equal error
 *  would hide. */
export const writesCallsAsTaken = (call: string, takesArguments: (name: string, count: number) => boolean): boolean =>
  call !== "" &&
  !SPACED_BRACKET.test(blankedLiterals(call)) &&
  callsTakeTheirCounts(call, (name, count) => takesArguments(name, count) && pairsLetArguments(name, count));
