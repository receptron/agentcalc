# fix: a range decided by a value fails before a later call is looked into (#287)

## Problem

In B3 of an empty sheet, `=CHOOSE(1,"q""#",#VALUE!):C5:B5&TRUE>IF(5-A3:F5,INDEX(C6:A4,1,1),0)` answered `#REF!` and
the same formula with `TRUE()` answered `#VALUE!`. Excel and LibreOffice read `TRUE` and `TRUE()` alike.

The evaluator replaces the calls of a formula one at a time, left to right. For each call it first asked whether the
call answers a blank cell (`blankChosenBy`), which evaluates the call's deciding arguments, and only then whether a
value before a range operator had already failed a range (`decidedRange`), as the comment there says it should be
first: "A value before a range operator fails the range before the call after it is evaluated". With `TRUE()`, that
call came before `IF` and its turn found the failed range `"q":C5`, so `#VALUE!`. With `TRUE` there was no call
between, so `IF`'s condition `A3:F5` was evaluated first; it holds B3, so B3 read itself and was answered as a cell on a
loop (`#REF!`).

## Scope

- The order of the two checks in the evaluator's call loop (evaluator.ts): the decided range first. Nothing else moves.
- Every formula whose answer changes is one with a range a value before it decides, followed by a call answering a
  blank cell: the range's failure is now its answer, as it already was once the loop reached any other call. Where
  the call read the formula's own cell, that is `#VALUE!` rather than the loop's `#REF!`.
- An error that decides no range (`=#VALUE!>IF(A3:F5,1,0)` in B3) still reads the call after it, so a loop through
  it is still `#REF!`.

## Tests

`tests/engine/test_decidedRangeBeforeCall.ts`: the issue's formula with `TRUE` and `TRUE()`, a pin that an error
deciding no range still reads the call after it, and a generated property: formulas of a range decided or not by a
value, a logical word, and a call reading cells around B3, answer alike with `TRUE` and `FALSE` written as calls.

Old against new over generated formulas of that kind: every answer that differs is such a formula moving from `#REF!`
to `#VALUE!`; on main the spelling changed the answer in some of them, on the fix in none.
