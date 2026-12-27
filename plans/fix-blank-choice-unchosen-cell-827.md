# fix: a choosing call's empty-cell reading looks up only the chosen cell (#827)

## Finding

`blankChosen` (`blankChoice.ts`) first asks `mayAnswerBlank` whether the call can answer an empty cell at all, and
that check told `isCellEmpty` for every cell written among the arguments, branches not taken included, in order up to
the first empty one. `isCellEmpty` (`sheetCellReads.ts`) settles every table that could spill into the cell
(`ensureSpillsReaching`) and fails on a missing sheet, so the check had effects of its own: `=SUM(IF(FALSE,C1,7))`
beside `=HSTACK(1,A1)` calculated the HSTACK, which reads A1 (a false cycle), and `=SUM(IF(TRUE,C1,Missing!A1))`
answered `#REF!` or 0 depending on whether C1 was filled.

## Rule

The pre-check only sketches: it reads the sheet as written, never settles a spill and never fails
(`cellEmptiness.ts`, `mayBeEmptyReader`). A cell may be empty unless it is written filled (a value, or a formula
source) or names a sheet the workbook lacks; a cell a table not calculated yet could still spill into may be empty.
Only the cell the call chooses is told with `isCellEmpty`, which settles and fails as the call reading it does. This was
settled with Codex after three findings on the old check's scan order (#825 and round 1 here): no rule for a cell a
spill may fill can match main both ways without settling it, which is the defect itself.

Consequences, on purpose: a missing sheet in a branch not taken no longer fails the formula through this reading;
where a table spills into the chosen cell, the condition's own reads come first.

## Change

- `cellEmptiness.ts`: `mayBeEmptyReader(resolveSheetData, isCellEmpty)`, true where a spill is pending
  (`spillsPendingReaching`), else `isCellEmpty`, which then calculates nothing; false on a missing sheet.
- `calculator.ts` → `sheetEvaluation.ts` → `EvaluatorContext.mayBeCellEmpty` → `answeredReferences.ts`
  (`blankChosenBy`) → `blankChoice.ts` (`Cells.mayBeCellEmpty`, falling back to `isCellEmpty` where none is given).
- `blankChoice.ts` `readAhead`: a deciding argument handing a workbook function on by name (a bare name the registry
  knows and is no built-in) is not evaluated ahead, as it is called again; main called it once more where the chosen
  cell was empty.

## Left out

- The deciding argument is still calculated once ahead and once by the call where the chosen cell may be empty
  (`=SUM(IF(ABS(1),A4,7))`, A4 empty), as on main.
- #790's bracketed and nested one-cell-range catchers, which can now follow.

## Verification

- `tests/engine/test_blankChoiceUnchosenCell.ts`: the issue's row and seven sibling choosers answer 7, 1, 7 and as
  their `C1:C1` form, drawing once; a chosen cell a spill fills reads its value, one not filled reads empty; a chosen
  cell in a real cycle still fails; a missing sheet fails only in the branch taken, with the draw in the branch taken
  kept; MAP and BYROW handed a workbook function call it as the formula does; the condition-first order is pinned; the
  pure reading tells only the chosen cell and evaluates nothing when no written cell may be empty.
