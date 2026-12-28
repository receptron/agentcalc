# fix: a TAKE or DROP slice as a range end reads as its reference (#574)

## Problem

With A1:A3 holding 2, 5, 7, `=SUM(TAKE(A1:A2,1):A3)` answered `#VALUE!` where `=SUM(A1:A3)` answers 14; `DROP` the
same, at either end. An `INDEX` there already reads as its reference, and #874 gave a slice in a union that reading.

## Change

- New pure `src/engine/sliceRangeEnds.ts`: each operand of a range chain (`rangeOperands.ts` `rangeChains`) that is a
  `TAKE` or `DROP` of one written reference at literal positions (`unionSliceMembers.ts` `isLiteralMemberCall`, the
  rule the union members follow) is written as the reference it answers (`TAKE(A1:A2,1):A3` → `A1:A3`). A formula
  binding either name, a call answering no written reference, and a source holding the formula's own cell are left
  as written.
- `unionMemberReading.ts` `unionMembersWrittenIn` writes such range ends before the unions, so it runs wherever the
  union members are written: before anything reads the formula, and again after reference calls are resolved
  (`TAKE(OFFSET(A1,0,0,2,1),1):A3`). The helper reports where each reference now stands; the caller sets each on its
  own sheet beside an end on another (`withSplicedReferencesOnSheets`, as a reference call's answer is set), bounds the
  chains the rewrite makes (`withRangeChainsBoundedInEvaluatorForm`) and writes their intersections
  (`withIntersectionsWritten`), as for a range written so.

## Left out

- A slice whose position is calculated (`TAKE(A1:A2,1+0):A3`), as for union members: reading it ahead could take a draw.
- A slice inside a choice or a LET at a range end (`IF(TRUE,TAKE(A1:A2,1)):A3`): the choice's own range-end reading
  (`choiceRanges.ts`) follows only a written cell or an INDEX, OFFSET or INDIRECT call: #897.

- A slice ending a range nested inside another range's end (`A1:INDEX(TAKE(A1,1):A3,2)`): `rangeChains` reads only the
  outer chain's operands.
- A slice after a name or bracket and a space (`SUM (TAKE(A1:A2,1)):A3`, `A1:A2 TAKE(A1:A2,1):A3`): the grammar decides
  whether the space intersects or brackets a call.

## Tests

`tests/engine/test_sliceRangeEnds.ts`: the pure rewrite in both directions, and in a sheet each slice at either end or
both, under SUM, COUNT, ROWS, ISREF and in a union, against the range written out; ends on two sheets, a slice a
reference call exposes (spill, ISREF, AREAS), an intersection beside it, and the forms left out.
