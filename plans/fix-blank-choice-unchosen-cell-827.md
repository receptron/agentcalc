# fix: a choosing call's empty-cell reading looks up only the chosen cell (#827)

## Finding

`blankChosen` (`blankChoice.ts`) first asks `mayAnswerBlank` whether the call can answer an empty cell at all, and
that check told `isCellEmpty` for every cell written among the arguments, branches not taken included, up to the first
empty one. `isCellEmpty` (`sheetCellReads.ts`) settles every table that could spill into the cell
(`ensureSpillsReaching`), so `=SUM(IF(FALSE,C1,7))` beside `=HSTACK(1,A1)` calculated the HSTACK, which reads A1: a
false cycle.

## Rule

A cell the check reaches is told as `isCellEmpty` tells it (a missing sheet fails alike) wherever that calculates
nothing. Where a table not calculated yet could spill into it, the cell may be empty unless it is written filled, and the
table is left for the call (`cellEmptiness.ts`, `mayBeEmptyReader`). Only the cell the call chooses is then told with
`isCellEmpty`. A call that may answer anew when evaluated again (a draw, the clock, a workbook function or sampler handed on by name:
`answersAlikeReadAhead` and `SAMPLERS`) is not sketched at all, as its decision read ahead may differ from the call's own once a
sketched cell turns out filled. So the check answers as on main wherever no spill is pending, and for such calls.

Settled with Codex over two rounds: a wider rule (the check never fails on a missing sheet) changed results across the
engine that lean on that failure, and refusing to read ahead a workbook function lost the chosen blank.

Consequences, on purpose, only where a spill is pending into a cell the check reaches (accepted by Codex as the rule's
whole set, not case by case):

- Tables are calculated in the order the formula reads them: a condition before the chosen cell's spill, and sibling
  choices' chosen cells as the evaluation reaches them. Which of two colliding spills wins, and which draw a table
  takes, can change.
- A missing sheet the check would have met past such a cell is met only when the call reads it, failing or caught as
  that reading is (`=IFERROR(Missing!A1,7)` is 7), whether in a branch taken or not.
- The deciding argument is evaluated ahead and again by the call, as main already does where the cell is empty (#228).

## Change

- `cellEmptiness.ts`: `mayBeEmptyReader({ resolveSheetData, sourceSheetOf, isCellEmpty })`.
- `calculator.ts` → `sheetEvaluation.ts` → `EvaluatorContext.mayBeCellEmpty` → `answeredReferences.ts`
  (`blankChosenBy`) → `blankChoice.ts` (`Cells.mayBeCellEmpty`, falling back to `isCellEmpty` where none is given).

## Left out

- The deciding argument calculated once ahead and once by the call (#228).
- `=SUM(IFERROR(Missing!A1,IF(TRUE,7,C1)))` with C1 empty fails on main, before IFERROR can catch it; unchanged here.
- #790's bracketed and nested one-cell-range catchers, which can now follow.

## Verification

- `tests/engine/test_blankChoiceUnchosenCell.ts`: the issue's row and seven sibling choosers answer 7, 1, 7 and as
  their `C1:C1` form, drawing once; a chosen cell a spill fills reads its value, one not filled reads empty; a chosen
  cell in a real cycle still fails; a missing sheet past a written cell fails as on main and past one a table may fill does not, with the draw in
  the branch taken kept; a workbook function's blank answer is kept; the condition-first order is pinned; the pure reading tells only the
  chosen cell and evaluates nothing when no cell may be empty.
