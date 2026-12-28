# fix: a choice passing a TAKE or DROP slice beside ':' reads as the slice's reference (part of #897)

## Problem

With A1:A3 holding 2, 5, 7, `=SUM(IF(TRUE,TAKE(A1:A2,1)):A3)` answered `#VALUE!` where `=SUM(IF(TRUE,INDEX(A1:A2,1)):A3)`
answers 14. `choiceRanges.ts` `chosenCell` follows a written reference, an INDEX, or an OFFSET or INDIRECT read ahead;
a slice it chooses was left as text, so the range end was no reference.

## Change

`chosenCell` reads a chosen `TAKE` or `DROP` of a written reference at literal positions as the reference it answers,
by the rule a union member or a range end written so follows (`unionSliceMembers.ts` `isLiteralMemberCall`, the
reference `answeredReferences.ts` `boundReferenceOf` finds, none on a missing sheet or reaching the own cell). Everything
else about the choice (when it is read ahead, what draws) is unchanged, so a slice is read where an INDEX in its place is.

## Left out

- A choice as a union member, `(IF(TRUE,TAKE(A1:A2,1)),A3)`: on main every choice there is `#VALUE!`, a written cell
  too (`(IF(TRUE,A1),A3)`), so the issue's union half is no slice question; it stays open in #897.
- A slice at a calculated position, of a bracketed reference, or of an array, as for union members.

## Tests

`tests/engine/test_choiceSliceRangeEnd.ts`: every slice under IF, IF's else branch, CHOOSE, IFS, SWITCH and a drawn IF, at
either end, under SUM, COUNT, ROWS and ISREF, against the same choice passing the reference written out; the issue's sum;
a drawn decision drawn once; the forms left out.
