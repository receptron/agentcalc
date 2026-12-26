# Fix: a catcher answering its first argument answers that argument's reference (#771)

## Problem

`LET(x,IFERROR(A11,5),ISBLANK(x))` was FALSE where `ISBLANK(IFERROR(A11,5))` is TRUE, and `ROW(IFERROR(A1,5))` was
#VALUE!. `referenceNamedBy` (`chosenArgument.ts`), which LET's binding and the readers needing a reference (ROW,
ISREF, CELL, OFFSET's base, AREAS, a bound name beside ':') follow, took a choice only where it answers an argument.
A catcher that catches nothing answers its first argument's value (`chosenReading.ts`), so the reference that
argument names was lost.

## Fix

`chosenText`, the choice step of `referenceNamedBy`, follows a catcher that answered a value to its first argument:
that value is the first argument's, since a caught error answers the fallback as an argument. It does so only where
the first argument may be decided ahead (`decidedAlikeAhead`: it draws nothing), since following it evaluates it again;
a first argument that draws reads as before. The reference reading then goes on through that argument as through any
chosen one: a reference, a reference call or a choice is followed, anything else names no reference.

## Left out

A catcher written beside ':' with a calculated first argument is read by the range operator's own rule (#712).

## Unchanged elsewhere

An old-against-new run over generated catchers (IFERROR, IFNA; first arguments naming references, blanks, errors,
values, arrays, unions, draws; fallbacks; reference, value and bound readers) differs only where the new answer is
the formula with the catcher's first argument written in its place. That property is the generated suite in
`tests/engine/test_letBindsReference.ts`.
