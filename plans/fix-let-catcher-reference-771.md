# Fix: a catcher answering its first argument answers that argument's reference (#771)

## Problem

`LET(x,IFERROR(A11,5),ISBLANK(x))` was FALSE where `ISBLANK(IFERROR(A11,5))` is TRUE, and `ROW(IFERROR(A1,5))` was
#VALUE!. `referenceNamedBy` (`chosenArgument.ts`), which LET's binding and the readers needing a reference (ROW,
ISREF, CELL, OFFSET's base, AREAS, a bound name beside ':') follow, took a choice only where it answers an argument.
A catcher that catches nothing answers its first argument's value (`chosenReading.ts`), so the reference that
argument names was lost.

## Fix

`chosenText`, the choice step of `referenceNamedBy`, follows a catcher that answered one value (not an array decided element by element) to its first argument
(`caughtNothingIn`) only where all of these hold, and reads it as before otherwise:

- the first argument answers only references written in it (`answersWrittenReference`, writtenReferenceChoice.ts):
  a sole reference, or an IF with both branches, CHOOSE, IFS or SWITCH whose every answer does, each written as a call (name and parenthesis adjacent). Any
  other call (a nested catcher included, whose fallback is decided again when read; INDEX, OFFSET, TAKE, XLOOKUP, …), a LET, a value or a union is not followed, so
  each keeps the reading and the error checks it has today;
- the value is the first argument's: a fallback written is chosen as an argument, never as a value; one written empty
  is chosen as the value 0, so there the first argument's own outcome, read as the catcher reads it, decides;
- deciding the catcher took no draw (the formula's draw count is unchanged across the decision), and the first
  argument is written with no draw (`decidedAlikeAhead`, `readAheadAlike`), which also covers a draw the count cannot
  see, such as one outside a cell.

Codex rounds 1 to 4 each found a first-argument shape whose second reading differed from the first; the rule is
therefore stated as the shapes PERMITTED, and everything else reads as before.

## Left out

A LET range end bound to a catcher naming a blank cell is read as a time, as the same end bound to an IF choosing it
already is on main (#789).

A catcher written beside ':' with a calculated first argument is read by the range operator's own rule (#712).
A catcher over a reference-returning call (INDEX, OFFSET, TAKE, DROP, XLOOKUP) still answers a value, inline and bound,
as on main: `ISREF(IFERROR(TAKE(A2,1),5))` is FALSE.

## Tests

`tests/engine/test_letBindsReference.ts` pins the issue's forms, a caught error and an empty fallback answering 0, a
handed draw and a union read as before, and generates catchers answering their first argument over reference and bound
readers, each against the first argument written in its place.

## Compared with main

A throwaway old-against-new run over generated catchers (first arguments naming references, blanks, errors, values,
arrays, unions, reference calls, choices, draws, a handed draw; fallbacks written and empty; reference, value, bound,
lookup and aggregate readers) differed only where the new answer and draws equal the formula with the catcher's first
argument written in its place.
