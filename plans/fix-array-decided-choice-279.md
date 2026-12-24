# fix: a choice decided by a drawn table is not decided ahead (#279, case 1)

## Problem

`chosenReading` (chosenReading.ts) decides a choosing call by evaluating its first deciding argument. When that
argument answers a table, `decided` gives up (`DecidedByArray`) and the caller calculates the whole call as written,
so the argument is evaluated twice. With A1:A4 = 1..4, `=AGGREGATE(14,4,A1:A4,IF(RANDARRAY(1,2)<0.2,1,2))` drew
twice and answered from the second table; so did SUM, ISREF and ROWS of such a call. A deciding argument written
with a range or array constant is already left undecided without being evaluated.

## Decision (Codex decision consult, posted on #279)

Option (b), narrowed: skip the decision only where the first deciding argument surely answers a table of more than
one cell from its text alone. Every choosing function reads its first argument first, so for such an argument
`decided` returns null today once it has evaluated it; skipping changes nothing but that evaluation.

- `drawnTableExpression.ts` (new, pure): `isDrawnTableExpression` permits an expression of plain numbers, error
  literals, brackets, signs and arithmetic or comparison operators over exactly one `RANDARRAY(rows[,columns])` with
  whole-number sizes giving more than one cell inside the sheet. Anything else is refused.
- `chosenReading.ts`: `ChoosingSources.surelyAnswersTable`, asked of the first argument when the deciding kind is
  `calls`; `functions/chosenArgument.ts` injects the predicate.
- Option (a), carrying the evaluated table into the elementwise calculation, is left for later: it needs a faithful
  representation of a calculated table and changes how operands are evaluated.

## Left open

A one-cell table (`RANDARRAY(1,1)`, `RANDARRAY()`), a size that is calculated (`RANDARRAY(1,A2)`), RANDARRAY's other
arguments (`RANDARRAY(1,2,0,1)`), a name split from its bracket (`RANDARRAY (2)`, no call), other calls that
answer tables (`SEQUENCE`, `FILTER`), a drawn table inside another call (`IFNA(IF(RANDARRAY(1,2)<0.2,1,NA()),2)`) and a
later IFS or SWITCH condition reached by the decision are still evaluated more than once. Where a later argument fails
while the call is lifted (`SUM(IF(RANDARRAY(2),1,SEQUENCE(Foo!A1)))` with no sheet Foo), the evaluator falls back to the
ordinary handler and reads the first argument again; only the decision's draw is removed there. A one-cell table cannot be skipped:
an error it answers collapses to one value, so `ISREF(IFERROR(SEQUENCE(1)<#N/A,A1))` is TRUE.

## Verification

- `tests/engine/test_drawnTableExpression.ts`: the predicate both ways (accepted shapes; one-cell, invalid,
  calculated and extra sizes; other calls, names, references, text, logicals, two calls, malformed and deeply
  bracketed text).
- `tests/engine/test_arrayDecisionReadOnce.ts`: RANDARRAY scripted to answer two tables in turn; AGGREGATE with
  errors kept and left out, the six choosing functions, SUM, ISREF and ROWS draw once and answer from the first table;
  two choices written alike draw once each; the refused shapes still draw twice. A generated check over choosing
  functions, branches and readers: every answer equals the one with RANDARRAY answering the first table every time,
  from one draw.
- Old against new (origin/main beside this branch) over generated formulas, RANDARRAY answering a fixed table for its
  size: choosers × deciding expressions (accepted and refused) × branches × readers, whole grids compared. No answer
  differs; calls only drop, and only for accepted expressions.
