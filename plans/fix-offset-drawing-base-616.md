# fix: OFFSET of a drawing calculation answers its error in its turn (part of #616)

## Problem

`=OFFSET(RAND()/0,0,0)` answered `#VALUE!` without drawing, where `=OFFSET(ABS(0.4)/0,0,0)` answers `#DIV/0!`. OFFSET's
reference calls are resolved in the text before a formula is evaluated (`resolveReferenceCalls`), and its base is read
there only when it answers alike; a base that draws named no reference, so the call was written as `#VALUE!`.

## Fix

The fix is limited, on purpose, to the cell formulas `permittedOffsetFormula.ts` lists: the OFFSET call alone (or
nested in OFFSET), or one reader of a range or reference (ROWS, COUNTIF, SUMIF, XLOOKUP, ISREF, …) whose only computed
argument is that call, at a place it reads as a range, every other argument a written value or a reference. Its base
must call no choosing, catching or reference function and write no range or array, and its moves are plain. Review
found that a wrapper, another draw, a second computed argument or a deciding base each bring a reading
order of their own; the list says what is permitted, so every other formula reads such an OFFSET exactly as main does.

In a permitted formula (`drawingOffsetBase.ts`, scoped per cell formula in `sheetEvaluation.ts`), a base that is a
drawn table (`drawnTable.ts`: it draws and can answer no reference):

- **The text rewrite** leaves the OFFSET as written (an OFFSET whose base is such an OFFSET too).
- **The call's own turn** (OFFSET's handler, and the reader) evaluates the base once: its error, else `#VALUE!`.
- **A call's range places before a later error** read it first, as they read a drawn table (`isDrawingOffsetCall`
  beside `isDrawnTable` in the evaluator's deferred reading).

## Tests

`tests/engine/test_offsetDrawingBaseError.ts`: permitted formulas against the drawless form with their draw counts;
formulas outside the list against main's answers and draws; `isPermittedOffsetFormula` in both directions.

## Left open

Every formula outside the list, which reads as main does, among them: a wrapper (`SUM(O)`, `IFERROR(O+1,RAND())`,
`NA()+O`), an earlier error (`SUM(NA(),O)`: #817), a nested reader (`SUM(SUMIF(O,1,#REF!))`) or drawing criterion
(#698, #704), a later drawing reference call (#704), an array criterion (#628), a range ending at it, a deciding base
(`OFFSET(IF(RAND()<0.5,1/0,NA()),0,0)`), a drawing move, and the same OFFSET written twice.
