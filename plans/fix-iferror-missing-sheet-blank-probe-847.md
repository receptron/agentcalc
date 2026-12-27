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
  Below that call (an IFERROR inside `IF`, `LET`, a fallback) nothing is caught.
- `answeredReferences.ts`: `argumentsAsReferences` sets `untoldCaught` for an argument that answers alike again (no
  draw: the held-decision machinery still vetoes a formula naming a missing sheet, so a drawing call would decide
  otherwise). Array operands and the evaluator's range-operator path do not, so those are `#REF!` as before.
- `caughtFirstArguments.ts` (pure): the same rule as a text walk. Every IFERROR that is, whole, an argument of a call
  that reads its arguments as references (`readsArgumentsAsReferences`, shared with `argumentsAsReferences`) and
  catches there has its first argument blanked before the lifted INDEX / MATCH read-ahead (`onKnownSheets` in
  evaluator.ts) looks for missing sheets, so the area or match type is read once wherever the sheet is caught, and
  refused as before wherever it is not.

## Left out

- A missing sheet in a branch not taken, in `CHOOSE`/`IFS`/`SWITCH`, in an IFERROR inside a choosing call, a `LET` or
  another IFERROR's fallback, as a range end, under an operator (`&`, `+0`), in an IFERROR whose first argument may
  answer a table, or in a call that may draw: as before.

## Verification

- `tests/engine/test_blankChoiceMissingSheet.ts`: the issue's rows; a generated set of readers × IFERROR shapes ×
  fallbacks × C1 states answers as the same call over a cell holding a missing sheet's `#REF!`; the left-out shapes
  still `#REF!`; `blankChosen` in both directions.
- `tests/engine/test_caughtFirstArguments.ts`: the blanking in both directions.
- `test_liftedOperandReadOnce.ts` and `test_indexAreaReadOnce.ts` pinned the `#REF!` for an IFERROR-caught match type,
  area and position; they now pin the oracle's answers and the single draw.
- Differential against main over readers × choosing calls × missing references × fallbacks × C1 states: every answer
  that changed equals the error-cell oracle's.
