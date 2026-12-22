# fix: a range argument ending at a call that draws is #VALUE! (#316)

## Problem

`=COUNTBLANK(A1:RAND())` answers 0 where `=COUNTBLANK(A1:0.5)` and `=ROWS(A1:RAND())` answer #VALUE!. A range place's
argument is evaluated ahead for the error it is (`computedRangeError`) only when it answers alike again; a draw is
declined, and COUNTBLANK and COUNTIF then read the range as a table of cells and count it.

## Fix

- `endsAtValueCall` (src/engine/valueCallRangeEnd.ts, pure): the whole argument is one range chain with an operand
  that is a built-in call answering a value, never a reference (not IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET,
  LAMBDA, INDEX, OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY or XLOOKUP). A workbook's own function does not count.
- `computedRangeError`: an argument not decided ahead that `endsAtValue` finds is evaluated once and answers its error
  (#VALUE! when it is somehow none). The call reading it is then never run, so the draw is taken once, as ROWS takes it.

## Left as it is

- Adding SAMPLE, LHS and RANDOM.DRAW to the shared list of calls answering anew, which the issue names as possible
  once this holds, is a separate change.
