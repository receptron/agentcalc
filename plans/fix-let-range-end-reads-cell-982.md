# fix: a plain LET range end passes its reference unread (#982)

## Problem

A1 `=ROWS(LET(x,B1,x):B2)`, B1 `=A1*0+1`: both cells answer `#REF!` (a loop), where `=ROWS(B1:B2)` and
`=ROWS(IF(TRUE,B1):B2)` answer 2 and leave B1 its own value. `passedReference.ts` `letPassed` calculates the LET and its
reference to compare them (`answersAgree`); calculating B1 reaches A1, the cell being calculated.

## Rule (what is permitted)

A LET that `plainLetReference` reads (every bound value and the calculation a plain reference or a name bound to one)
passes that reference without reading anything, only where all of these hold:

- it stands where a LET's names may already be written in place (`ahead.lets`, choiceRanges.ts): the range is the
  whole formula or a whole argument of a plain reader (`READERS`) held by no other call, its other end one cell
  (`endsBesideOneCell`), and the formula around it calls only those readers and choices, holding no text, sheet,
  array, arithmetic or name outside ASCII (`mayWriteLetBeside`);
- the cell's own formula may have its chains read (`cellFormulaAnswersAlike`, #995): no draw, sampler or clock, no
  defined name, database function, LAMBDA or callback helper, and at most one range operator beside a call;
- the LET's name touches its bracket (`adjacentCallParts`): `LET (` is no call to the evaluator.
- the cell's own formula writes no whole row or column (`writesWholeReference`): the evaluator bounds it to the
  sheet's data before the LET is read, probing cells there, so a bounded reference would lose its whole-line extent.

Everything else reads as on main, the agreement check included.

Review round 1 found the first version (plain cell formula only, any placement) passing the reference into an
intersection the splice then ignored, into a formula whose sibling chain is read by the count of the original text,
and through a spaced `LET (`; the placement was narrowed to the existing `lets` one rather than patched case by case.

## Catchers

`IFNA(B1,A2)` / `IFERROR(B1,A2)` beside `:` must read B1 to decide whether it is caught; their IF spelling
`IF(ISNA(B1),A2,B1)` loops on main the same way. They are left as they are, and a test pins that they answer as their
IF spelling.

## Consequence

A plain LET naming a cell that holds an error (or a number past the doubles) now passes the reference, as the written
reference does; main read the error. This overlaps #841 (PR #981) for plain LETs only; catchers are untouched.

## Verification

- Old vs new over generated plain LET range ends beside value, blank, error and A1-depending cells and several readers
  (inside and outside the placement):
  every changed answer equals the formula with the reference written in place; formulas drawing, reading the clock,
  calling LAMBDA/MAP/BYROW, a database function, or holding non-ASCII text answer as on main.
- `tests/engine/test_letRangeEndUnread.ts`: issue rows, the excluded formulas and placements, a spaced `LET (`,
  catchers vs IF spelling, a seeded comparison with the written reference; each rule condition removed turns it red.

## Left open (part of #982)

The same loop in a LET range end at any other placement (a choice's answer, a nested LET binding, a bracketed or
`$`-anchored end, an intersection, a reader outside `READERS`) and in a drawing formula (the scripted-draw case in
the issue).
