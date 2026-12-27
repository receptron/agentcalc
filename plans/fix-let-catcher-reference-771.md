# Fix: a catcher answering its first argument answers that argument's reference (#771)

## Problem

`LET(x,IFERROR(A11,5),ISBLANK(x))` was FALSE where `ISBLANK(IFERROR(A11,5))` is TRUE, and `ROW(IFERROR(A1,5))` was
#VALUE!. `referenceNamedBy` (`chosenArgument.ts`), which LET's binding and the readers needing a reference (ROW,
ISREF, CELL, OFFSET's base, AREAS, a bound name beside ':') follow, took a choice only where it answers an argument.
A catcher that catches nothing answers its first argument's value (`chosenReading.ts`), so the reference that
argument names was lost.

## Fix

`chosenText`, the choice step of `referenceNamedBy`, follows a catcher that answered a value to its first argument
(`caughtNothingIn`) where:

- the value is the first argument's. A fallback written is chosen as an argument, never as a value; one written empty
  is chosen as the value 0, so there the first argument's own outcome, read as the catcher reads it, decides;
- deciding the catcher took no draw (the formula's draw count is unchanged across the decision), and the first
  argument is written with no draw (`decidedAlikeAhead`, `readAheadAlike`). The count is the rule; the written checks
  also cover a draw the count cannot see, such as one outside a cell;
- the first argument writes no union, whose areas XLOOKUP and the range readers check by the text written.

The reading then goes on through that argument as through any chosen one. Anything else reads as before.

## Left out

A catcher written beside ':' with a calculated first argument is read by the range operator's own rule (#712).

## Tests

`tests/engine/test_letBindsReference.ts` pins the issue's forms, a caught error and an empty fallback answering 0, a
handed draw and a union read as before, and generates catchers answering their first argument over reference and bound
readers, each against the first argument written in its place.

## Compared with main

A throwaway old-against-new run over generated catchers (first arguments naming references, blanks, errors, values,
arrays, unions, reference calls, choices, draws, a handed draw; fallbacks written and empty; reference, value, bound,
lookup and aggregate readers) differed only where the new answer and draws equal the formula with the catcher's first
argument written in its place.
