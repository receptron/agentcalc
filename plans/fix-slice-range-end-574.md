# fix: a TAKE or DROP slice as a range end reads as its reference (#574)

## Problem

With A1:A3 holding 2, 5, 7, `=SUM(TAKE(A1:A2,1):A3)` answered `#VALUE!` where `=SUM(A1:A3)` answers 14; `DROP` the
same, at either end. An `INDEX` there already reads as its reference, and #874 gave a slice in a union that reading.

## Change

- New pure `src/engine/sliceRangeEnds.ts`: in a formula with no space between two operands, in a range chain opening the formula or following an operator, a
  separator or a bracket (not a sheet's `!`),
  (`rangeOperands.ts` `rangeChains`) whose every operand is on the formula's own sheet, written bare, a written end
  being a cell, each operand that is a `TAKE` or `DROP` of one written reference at literal positions
  (`unionSliceMembers.ts` `isLiteralMemberCall`, the rule the union members follow) and answers bare cells is written
  as that reference, unless it is an invocation's argument (`f)(TAKE(…))`, `rangeOperandBrackets.ts` `isInvocation`)
  (`TAKE(A1:A2,1):A3` → `A1:A3`). This is stated as what is permitted: such a chain, once written, needs nothing more
  than bounding to read as the range written out. A formula binding either name is left as written.
- `unionMemberReading.ts` `unionMembersWrittenIn` writes such range ends before the unions, bounding the chains they make
  (`withRangeChainsBoundedInEvaluatorForm`), so it runs wherever the union members are written: before anything reads
  the formula, and again after reference calls are resolved (`TAKE(OFFSET(A1,0,0,2,1),1):A3`).

## Left out

Each keeps main's answer:

- A slice whose position is calculated (`TAKE(A1:A2,1+0):A3`), as for union members: reading it ahead could take a draw.
- A slice inside a choice or a LET at a range end (`IF(TRUE,TAKE(A1:A2,1)):A3`): the choice's own range-end reading
  (`choiceRanges.ts`) follows only a written cell or an INDEX, OFFSET or INDIRECT call: #897.
- A chain with an operand on another sheet or naming one (`T!A1:TAKE(A2:A3,1)`, `TAKE(T!A1:A2,1):A3`): written out, its
  ends would need the sheet reading a typed formula gets before the evaluator.
- A chain with a whole row or column end (`1:2:TAKE(A1:A2,1)`): written out, it would need expanding as well as bounding.
- A formula with a space between two operands (`TAKE(A1,1):A3 A1:A2`, `(TAKE(A1,1):A3) A1:A2`,
  `SUM (TAKE(A1:A2,1)):A3`): the grammar decides whether the space intersects or brackets a call.
- A slice ending a range nested inside the right-hand end of another range (`A1:INDEX(TAKE(A1,1):A3,2)`): `rangeChains`
  skips that end's interior.

## Tests

`tests/engine/test_sliceRangeEnds.ts`: the pure rewrite in both directions, and in a sheet each slice at either end or
both, under SUM, COUNT, ROWS, ISREF and in a union, against the range written out; a slice a reference call exposes (spill,
ISREF, AREAS) and a chain of three ends, bounded; each form left out at main's answer.
