# test: pin a catcher over an empty cell written as a one-cell range (#790)

## Finding

On current main the issue's rows (`=COUNTA(IFNA(A4:A4,0))`, `=ISBLANK(IFNA(A4:A4,0))`, `=COUNTA(IFERROR(A4:A4,0))`)
already answer as their `A4` form: the evaluator hands the catcher on as the reference `A4:A4` it chooses
(`chosenReferenceBy`, `answeredReferences.ts`), so the reader reads the empty cell.

## Scope

- Test only: the issue's rows, and equality with the cell written alone for IFNA and IFERROR over one-cell ranges on
  this sheet, another sheet and absolute, under COUNTA, ISBLANK, `&`, ROWS, COUNTBLANK and TYPE.
- Left out, #827: the bracketed and nested forms (`IFNA((A4:A4),0)`, `IFNA(IF(TRUE,A4:A4),0)`,
  `IFNA(IFNA(A4:A4,0),1)`) still answer a value. Reading them through the empty-cell reading of a choosing call
  (`blankChoice.ts`) was tried in this PR and withdrawn after review: that reading looks up every cell among the
  call's arguments before the call decides, so one-cell ranges took on its false cycles, a missing sheet failing before
  the call decides, and a workbook callback run again. #827 is that reading's defect, shown with a cell; the forms can
  follow once it looks up only the cell the decision picks.
- Left out, #265: a reference in redundant double brackets read by LET or ISREF.

## Verification

- The test passes on origin/main and on this branch; it pins behaviour main already has.
