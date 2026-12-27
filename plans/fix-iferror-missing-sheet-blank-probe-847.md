# fix: a choosing call's empty-cell reading takes a cell on a missing sheet for a filled one (#847)

## Finding

`blankChosen` (blankChoice.ts) reads a choosing call ahead for an empty cell it may answer, so a reader can read that
cell as empty. `mayAnswerBlank` and `answeredBlank` tell each cell's emptiness through `isCellEmpty` /
`mayBeCellEmpty`, which throw `#REF!` for a sheet the workbook lacks (sheetCellReads.ts, cellEmptiness.ts). Nothing
catches that throw, so the whole formula answered `#REF!` before the call decided: `IFERROR` never caught it, and a
branch not taken failed the formula. Not only a fallback that may answer a cell: `=SUM(IFERROR(Missing!A1,7))` and
`=SUM(IF(FALSE,Missing!A1,7))` failed alike.

## Change

- `blankChosen` tells emptiness through `filledWhereUntold`: a cell whose emptiness fails with a formula error is read
  as filled. Such a cell answers its error, never a blank, so the reading leaves the call to its own evaluation, which
  catches the error, never reads the cell, or passes `#REF!` on, in turn. Any other failure is thrown as before.

## Verification

- `tests/engine/test_blankChoiceMissingSheet.ts`: the issue's rows; `IFNA` and a branch taken still `#REF!`; every call
  of a generated set of readers × choosing calls × fallbacks × C1 states answers as the same call over a cell holding
  a missing sheet's `#REF!`; `blankChosen` with a throwing emptiness reader in both directions. Red on main.
- Differential over a wider generated set (readers, choosing calls, single, range and quoted missing references,
  fallbacks, C1 states) against main: every answer that changed equals the error-cell oracle's; run with the script
  in the PR description.
