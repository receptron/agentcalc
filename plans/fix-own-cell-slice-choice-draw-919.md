# fix: a drawn choice beside ':' passing a slice that holds its own cell draws as LET does (#919)

## Problem

With A1:A5 holding 2, 5, 7, 11, 13, `=SUM(IF(RAND()<2,TAKE(A1:C2,1,1)):A3)` in C1 drew its condition several times in
every calculation of the sheet, where `=LET(r,RAND(),SUM(IF(r<2,TAKE(A1:C2,1,1)):A3))` draws it once in each.
`choiceRanges.ts` `chosenCell` decided the choice, then found no reference for the slice (its source holds C1, so
`sliceReference` refuses it) and left the choice as written; the argument reading, the range operator and the choosing
handler each decided it again.

## Change

Permitted, and nothing else: a chosen `TAKE` or `DROP`, given a count of arguments it takes, of one written reference
holding the formula's own cell, at literal positions (`ownCellSlice.ts` `isOwnCellSlice`, pure). `chosenCell` writes such
a slice in the choice's place once decided, as it writes a chosen reference, so the decision is drawn once per
calculation and the slice meets its loop as the slice written there does.

`unionSliceMembers.ts`: the shape `isLiteralMemberCall` checks is lifted into `literalMember` (name, count, source), so
both rules read one shape; `isLiteralMemberCall` is unchanged (old and new compared over generated texts).

## Answers

Every formula this reaches answers as the slice written in the choice's place and as the LET form, with iterative
calculation on or off. Readers that look for the reference in their own handler (`COUNTBLANK`, `COUNTIF` and the other
criteria functions, `OFFSET`, `XLOOKUP`) answered something else on main (`0`, `#VALUE!`, `#N/A`); they now answer the
written slice's and the LET form's answer, the loop's.

## Left out

A chosen argument the range end cannot read as a reference and that holds no own cell (a calculated position, an
array, another call) is still decided more than once without a loop; that is #606's shape.

## Tests

`tests/engine/test_ownCellSlice.ts`: the issue's rows against their LET form; own-cell slices under drawn IF, CHOOSE and
IFS at either end, under plain, reference and criteria readers, iterating or not, against the written slice's answer
and the LET form's answer and draws; slices left out; `isOwnCellSlice` both ways.
