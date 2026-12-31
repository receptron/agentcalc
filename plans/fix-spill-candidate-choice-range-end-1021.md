# fix: the spill-candidate scan reads a choosing call ending a range as the range (#1021)

## Problem

With A1:A3 = 1, 2, 3 and B1 `=C2`, C1 `=IFERROR(1/0,A1):A2` spills 1, 2, but B1 reads 0, where with C1 `=A1:A2` it reads 2. The same holds for `=IF(TRUE,IFERROR(1/0,A1):A2)` and for any `IF`, `IFS`, `CHOOSE`, `SWITCH`, `IFERROR` or `IFNA`
ending a range (`=IF(TRUE,A1):A2`, `=A2:CHOOSE(1,A1)`). With A3 `=C2+10`, C1 `=A2:IFERROR(A3,A1)` spilled 2, 10 and A3
showed 10, where `=A2:A3` reports the loop (`#REF!` in C1 and A3).

## Cause

`sheetSpills.ts` `isSpillCandidate` decides from the formula's text (`arrayOperands`) which cells may spill. The
evaluator replaces a choosing call beside `:` by the cell it passes (`choiceRanges.ts`), so the range may spill, but the
scan sees a call that answers no table beside a single cell, so the cell is no candidate: a read of a cell it spills
into does not calculate it first, and a loop through its table goes unnoticed.

## Change

`src/engine/rangeEndChoices.ts` `withRangeEndChoicesAsRanges`: before the scan, each `IF`, `IFS`, `CHOOSE`, `SWITCH`,
`IFERROR` or `IFNA` call standing beside `:`, with the brackets that only group it, is written as a range over several
cells. The scan then reads the formula as it reads that range written there: a candidate where the range stands outside
every call or in an argument a call may answer a table from (`IF(TRUE,…)`, `IFNA(…,5)`, `ABS(…)`), and no candidate
inside a reader such as `SUM(…)`.

`LET`, `INDEX`, `OFFSET`, `INDIRECT` and `TAKE` range ends are already candidates; the brute force over every public
function (in the PR) found no other range end the evaluator spills and the scan missed.

## Fail closed, and nothing else moves

Whether such a call passes a reference is known only once the formula is calculated, so the scan reads every choosing
call beside `:` as a range. Such a cell is a range-end candidate (`Candidacy` in `sheetSpills.ts`), kept apart from one
whose text says it may answer a table:

- it is calculated before a read that reaches where it may spill (`ensureSpillsReaching`), it counts as a table still
  to be calculated there (`spillsPendingReaching`), and a read that went ahead without it while it was being calculated
  is a loop once it spills there, as for any candidate;
- whether a box holds only written values (`spillsMayReach`, behind `writtenValuesOnly`), told without calculating
  anything, does not count it, so every permit that asks it answers as on main. Counting it there turned readers of a
  box it may reach to their refused answer, also where the call passed no reference and nothing spilled.

The side-by-side comparison against main (in the PR) shows every grid that changed is consistent: each reader answers
what it answers over the new grid's values written in place, and a loop reported is reported in the same cells as for
the range written out.

## Tests

`tests/engine/test_rangeEndChoices.ts`: the rewrite in both directions, the issue's sheets, and a reader asking
`writtenValuesOnly` of a box a range end may reach, answering as on main.
