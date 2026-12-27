# fix: a choosing call's empty-cell reading tells only the chosen cell's emptiness (#827)

## Finding

`blankChosen` (`blankChoice.ts`) first asks `mayAnswerBlank` whether the call can answer an empty cell at all, and
that check told `isCellEmpty` for every cell written among the arguments, branches not taken included.
`isCellEmpty` (`sheetCellReads.ts`) settles every table that could spill into the cell (`ensureSpillsReaching`), so
`=SUM(IF(FALSE,C1,7))` beside `=HSTACK(1,A1)` calculated the HSTACK, which reads A1: a false cycle.

## Change

- `sheetCellReads.ts`: `mayBeCellEmpty`, the same reading as `isCellEmpty` without settling spills. A spill only fills
  a cell, so it is true wherever `isCellEmpty` is. A missing sheet still fails as before.
- It is passed through `calculator.ts` → `sheetEvaluation.ts` → `EvaluatorContext` → `blankChosenBy` to
  `blankChosen`, whose pre-check uses it; `answeredBlank` still tells the chosen cell with `isCellEmpty`. Without it
  (a caller that gives none) the pre-check uses `isCellEmpty`, as before.
- A cell written as filled still skips the reading, so the deciding argument is not read ahead any more often than
  on main, except where a cell empty as written is later filled by a spill.

## Left out

- The deciding argument is still calculated once ahead and once by the call where the chosen cell may be empty
  (`=SUM(IF(ABS(1),A4,7))`, A4 empty): main does that too.
- #827's follow-on: the bracketed and nested one-cell-range catchers of #790 are not read through this reading here.

## Verification

- `tests/engine/test_blankChoiceUnchosenCell.ts`: the issue's row and seven sibling choosers answer 7, 1, 7 and as
  their `C1:C1` form, drawing once; a chosen cell filled by a spill reads its value, an unfilled one reads empty, a
  chosen cell in a real cycle still fails; the pure reading tells only the chosen cell and evaluates nothing when no
  written cell may be empty. Red on main for the unchosen-cell cases.
