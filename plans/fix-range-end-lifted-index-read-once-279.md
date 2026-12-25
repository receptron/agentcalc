# An INDEX taken element by element standing as a range end reads its area once (part of #279)

## Problem

`=SUM(A1:INDEX((A1:A2,A3:A4),{1;2},1,IF(RAND()<0.5,1,2)))` drew twice. A call beside a range operator is first read
for the reference it answers (`calledReference` → `indexCallReference` → `liftedIndexReference`), which draws the area;
an INDEX taken element by element answers no reference, so the call is then calculated (`callValue` →
`indexCallOverArray`), which drew the area again. No scope was open, so the first reading kept nothing. With an area
that draws between a valid and a failing one, the check and the calculation could disagree.

## Change

What is PERMITTED, all else as before (an area written as a choice between scalar values that INDEX writes once before lifting is then drawn once; a branch calling a database function such as `DSUM` keeps it from being written, so such an area still draws again): a call beside a range operator that is one INDEX lifting over its positions with
an area written other than a plain number (`liftedIndexCall`, as OFFSET's base) is read for its reference and, when it
answers none, calculated in one scope of that call (readAheadValues.ts), opened inline in `evaluateNamed` and closed
before the formula is read afresh with a reference. The existing INDEX key does the handoff.

## Left out

- An area that draws without a choice (`1+INT(RAND()*3)`): the formula root's `resolveIndexRanges` reads it before any
  scope opens, as it does TRIMRANGE's range: #724.
- An area that is a choice between references (`IF(RAND()<0.5,A1,A2)`): the calculation's held-decision pass decides it
  again; a remaining piece of #279.
- A range end that is a choice or another call (#606, #574), rewritten positions, d1 and d2 under a reader: other
  pieces of #279.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: either end, bracketed, under ROWS, areas failing or erroring by draw,
  positions by column: one draw (red on main); two occurrences draw their own; plain areas and a picked INDEX as before.
- Old and new compared over generated non-volatile range ends (unions, single areas and arrays; array, range and scalar
  positions; areas written as calls, text, references, errors, plain or left out; either end; brackets; value,
  reference and aggregate readers): no grid differs.
