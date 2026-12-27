# fix: IFERROR read by a reader catches a missing sheet's #REF! in its first argument (#847)

## Finding

`blankChosen` (blankChoice.ts) reads a choosing call ahead for an empty cell it may answer, so a reader can read that
cell as empty. `mayAnswerBlank` and `answeredBlank` tell each cell's emptiness through `isCellEmpty` /
`mayBeCellEmpty`, which throw `#REF!` for a sheet the workbook lacks (cellEmptiness.ts). Nothing catches that throw, so
`=SUM(IFERROR(Missing!A1,IF(TRUE,7,C1)))` and `=SUM(IFERROR(Missing!A1,7))` answered `#REF!` before IFERROR decided.

The same throw also fails `IF(FALSE,Missing!A1,7)`, `CHOOSE`, a range end and element-wise calls; existing suites pin
those as `#REF!` under the missing-sheet precedence, so they are left as they are.

## Change

- `blankChoice.ts`: `caughtAt` gives the first argument, where it answers no table and the reader sets `untoldCaught`,
  of an IFERROR that is the text read, emptiness readers that read a cell whose emptiness cannot be told (a formula
  error) as filled. Such a cell answers its error, never a blank, and IFERROR then answers its fallback as written.
  Below that call (an IFERROR inside `IF`, `LET`, a chosen answer, a fallback) nothing is caught.
- `answeredReferences.ts`: `argumentsAsReferences` sets `untoldCaught` for an argument that answers alike again, where
  the cell catches. Array operands and the evaluator's range-operator path do not catch.
- `untoldCatchScope.ts`: whether the cell catches, set in the cell's own frame (heldDecisionVeto.ts
  `withCellHolding`, so cells nesting deep cost no extra frame) from `catchesUntoldIn` on the formula with names
  written in and literals in the evaluator's form: it answers alike again, keeps what it reads (no chart or Database
  criteria) and writes no draw, sampler or LET / LAMBDA name anywhere (a bound name may stand for a built-in whose
  arguments the alike reading takes as unread, and a sampler may run where an enclosing call is refused only after
  lifting). With a draw, held decisions and the lifted INDEX / MATCH read-ahead still refuse a formula
  naming a sheet the workbook lacks, so a catch there would read the draw otherwise; such a cell answers as before.

## Left out

- A missing sheet in a branch not taken, in `CHOOSE`/`IFS`/`SWITCH`, in an IFERROR inside a choosing call, a `LET` or
  another IFERROR's fallback, as a range end, under an operator (`&`, `+0`), in an IFERROR whose first argument may
  answer a table, or in a cell that may draw, charts, reads Database criteria or binds a name: as before. Lifting that last limit needs the held-decision veto and the
  lifted read-ahead to tell a caught sheet from one that fails the call.

## Verification

- `tests/engine/test_blankChoiceMissingSheet.ts`: the issue's rows; a generated set of readers × IFERROR shapes ×
  fallbacks × C1 states answers as the same call over a cell holding a missing sheet's `#REF!`; the left-out shapes
  still `#REF!`; `blankChosen` in both directions.
- `test_liftedOperandReadOnce.ts` and `test_indexAreaReadOnce.ts` pinned the `#REF!` for an IFERROR-caught match type,
  area in a cell that draws nothing; they now pin the oracle's answers. Their drawing cases are unchanged.
- Differential against main over readers × choosing calls × missing references × fallbacks × C1 states: every answer
  that changed equals the error-cell oracle's; every reviewed formula that draws answers and draws as on main.
