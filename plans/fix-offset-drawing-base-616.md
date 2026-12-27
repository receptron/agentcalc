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
- **Spreading over array operands** skips such an OFFSET: it answers one error, never a table, so no scan reads it ahead
  of its turn (`spreadOperands` in the evaluator, in both scans).

A base that is itself such an OFFSET counts too, so a nested OFFSET draws its base once; the moves are not read, since
the base's error answers first.

A base that may answer a reference (`XLOOKUP(…,RAND())`) is no drawn table and is followed as before.

## Tests

`tests/engine/test_offsetDrawingBaseError.ts`: the issue's rows and consumers against the drawless form; draw order
against draws written before and after; held choices; range places before a later error against their LET forms; what
stays as it was. Three pins in `test_drawnTableErrorFirst.ts` that recorded main's `#VALUE!` move there.

## Left open

- A range ending at such an OFFSET (`SUM(A1:OFFSET(RAND()/0,0,0))`) still answers `#VALUE!` without drawing, inside a
  catcher too (`IFERROR(A1:OFFSET(RAND()/0,0,0),RAND())` is main's answer).
- SUM after an earlier error answers such an OFFSET's error first (`SUM(NA(),OFFSET(RAND()/0,0,0))` is `#DIV/0!`), as
  `TRIMRANGE` over the same calculation does on main: #817.
- A call that reads such an OFFSET inside another call (`SUM(SUMIF(…,1,#REF!))`), after an operator, or beside a drawing
  criterion answers the later error, as a drawn table there does on main (#698, #704).
- A later reference call that draws (`INDIRECT(RAND())`) is still resolved before the OFFSET's base is drawn (#704).
- A call lifted over an array criterion (`COUNTIF(OFFSET(RAND()/0,0,0),{1;2})`) draws the base once per element, as the
  engine takes every lifted call (#628).
- After a draw handed by name, a drawing sum range loses its error
  (`SUMIF(REDUCE(1,{100},RANDBETWEEN),1,OFFSET(RANDARRAY(2),0,0))` answers as `IF(RAND()<2,NA())` there does: #644).
- The drawless held choice `COUNTIF(IF(TRUE,OFFSET(ABS(0.4)/0,0,0),1),1)` answers 0 where the drawing one now answers
  `#DIV/0!`.
