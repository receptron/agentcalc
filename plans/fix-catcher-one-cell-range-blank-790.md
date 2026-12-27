# fix: a catcher over an empty cell written as a one-cell range answers the empty cell (#790)

## Finding

On current main the issue's own rows (`=COUNTA(IFNA(A4:A4,0))`, `=ISBLANK(IFNA(A4:A4,0))`, `=COUNTA(IFERROR(A4:A4,0))`)
already answer as their `A4` form: the evaluator hands the catcher on as the reference `A4:A4` it chooses
(`chosenReferenceBy`). The same range in brackets (`IFNA((A4:A4),0)`) or chosen by a choice inside the catcher
(`IFNA(IF(TRUE,A4:A4),0)`) still answered a value: that reference reading finds no sole reference there, and the
empty-cell reading (`blankChoice.ts`) took only a cell's reference, not a range over one cell.

## Scope

- `blankChoice.ts`'s reading of the cell a catcher or choice answers (`cellOf`, `mayAnswerBlank`) takes a range written
  over one cell of one sheet (`A4:A4`, `$A$4:$A$4`, `S!A4:A4`, in brackets or not) as that cell. A 3-D span and a range
  over several cells are read as before, and so is a reference an INDEX, OFFSET or INDIRECT call picks.
- `soleCell` keeps its meaning for its other callers. The one-cell test is shared with #772's `decidingOperands`
  (`isOneCellOfOneSheet`, formulaRefs.ts).
- Left out: a reference in redundant double brackets read by LET or ISREF (`=ISREF(IFNA(((A1)),0))`) differs from the
  bare cell for a cell's reference as well, and belongs to #265.

## Verification

- A throwaway harness ran catchers and choices (IFNA, IFERROR, IF, IFS, SWITCH, CHOOSE, nested, elementwise) over
  cells (empty, holding values, on another sheet, absolute) written as one-cell ranges bare, bracketed, through a
  choice, a CHOOSE or a LET, under COUNTA, ISBLANK, `&`, ISREF, ROWS, SUM, COUNTBLANK, LET, TYPE, ROW and COUNT, on
  origin/main and on this branch. No answer of the cell form changed; every changed answer of the range form equals
  its cell form. The range forms that still differ from their cell form are the double-bracket rows above (#265), and
  a cell holding the text `#N/A`, which differs before and after.
- `tests/engine/test_catcherOneCellRangeBlank.ts` goes red on main.
