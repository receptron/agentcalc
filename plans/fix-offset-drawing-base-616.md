# fix: OFFSET of a drawing calculation answers its error in its turn (part of #616)

## Problem

`=OFFSET(RAND()/0,0,0)` answered `#VALUE!` without drawing, where `=OFFSET(ABS(0.4)/0,0,0)` answers `#DIV/0!`. OFFSET's
reference calls are resolved in the text before a formula is evaluated (`resolveReferenceCalls`), and its base is read
there only when it answers alike; a base that draws named no reference, so the call was written as `#VALUE!`.

## Fix

A base that is a drawn table (`drawnTable.ts`: it draws and can answer no reference) is handled in three places:

- **The text rewrite** leaves such an OFFSET as written (an OFFSET whose base is such an OFFSET too), unless it stands
  beside `:`, where a range's own reading keeps main's answer.
- **The call's own turn** (OFFSET's handler, and a reference consumer such as ROWS reading it) evaluates the base once:
  its error, else `#VALUE!`. Inside the rewrite's scope (`drawingOffsetBase.ts` `resolvingAhead`) it still answers
  `#VALUE!` without drawing, so nothing read ahead draws.
- **A call's range places before a later error** read such an OFFSET first, in written order, as they read a drawn
  table (`isDrawingOffsetCall` beside `isDrawnTable` in the evaluator's deferred reading).

A base that may answer a reference (`XLOOKUP(…,RAND())`) is no drawn table and is followed as before.

## Tests

`tests/engine/test_offsetDrawingBaseError.ts`: the issue's rows and consumers against the drawless form; draw order
against draws written before and after; held choices; range places before a later error against their LET forms; what
stays as it was. Three pins in `test_drawnTableErrorFirst.ts` that recorded main's `#VALUE!` move there.

## Left open

- A range ending at such an OFFSET (`SUM(A1:OFFSET(RAND()/0,0,0))`) still answers `#VALUE!` without drawing.
- A call lifted over an array criterion (`COUNTIF(OFFSET(RAND()/0,0,0),{1;2})`) draws the base once per element, as the
  engine takes every lifted call (#628).
- After a draw handed by name, a drawing sum range loses its error
  (`SUMIF(REDUCE(1,{100},RANDBETWEEN),1,OFFSET(RANDARRAY(2),0,0))` is 0, as `IF(RAND()<2,NA())` there is: #644).
- The drawless held choice `COUNTIF(IF(TRUE,OFFSET(ABS(0.4)/0,0,0),1),1)` answers 0 where the drawing one now answers
  `#DIV/0!`.
