# fix: INDEX lifts over a position written as a range of several cells (#641)

## Problem

`=ROWS(INDEX(A1:A4,B1:B2))` answered `#VALUE!` where `=ROWS(INDEX(A1:A4,{1;2}))` answers 2; `AREAS` and `COLUMNS` of
the same calls split the same way. `referenceCalls.ts` `liftsOverPositions` decides whether INDEX answers element by
element (values) or one reference. It looked only for an argument answering a table by its text (an array constant, a
spill), so a bare range position was read as one reference position and failed.

## Fix

`liftsOverPositions` also lifts over a row or column position that is one range reference of more than one cell
(`spansSeveralCells`), as it does over the array that range holds. A single-cell range (`B1:B1`) and a single cell stay
one position.

## Scope

Only a bare range reference is added: a bracketed range, `LET(q,B1:B2,q)` and `B1:B2+0` already lift through the
evaluator. The answers that changed are each the answer of the same call with the range written as the array it holds,
missing-sheet areas included (that reading is the array form's, unchanged here).

## Tests

`tests/engine/test_indexRangePositions.ts`: the issue's rows against their array forms; single-cell positions unchanged.
