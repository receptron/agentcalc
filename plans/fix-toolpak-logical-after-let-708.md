# Fix: a ToolPak function refuses a logical after a LET argument binding a draw or the clock (#708)

## Problem

`EDATE(LET(f,RANDARRAY(3),ROWS(f)),TRUE)` and `EDATE(LET(f,NOW(),3),TRUE)` answered 34, reading TRUE as 1, where the
same call without the LET, or with the LET outside it, refuses the logical (#VALUE!). The refusal scan
(`toolpakLogicalRefusal.ts`) stops at the first argument not read ahead, since it may be an error that answers first.
A drawing argument is read ahead only when the call keeps its value (`drawnArgumentKeys`, `computedRangeReads.ts`),
and a bare name in it was taken for a callback the call may invoke, so a LET's own names refused the keep.

## Fix

For a ToolPak function, where an argument is one LET call written whole, `keepsDrawnNames` accepts a bare name that
the LET binds and that is spelled as no built-in, as `callsOnlyPureFunctions` does. A ToolPak function hands no
callback, so such a name is the LET's own value. The argument is then read once ahead, kept for the call, and the scan
goes on to the logical. A whole LET argument also hands no callback to its siblings, in every check that asks (`handsCallbackTo`: the
kept keys, `operandKeeper` and `keepsDrawnArgument`), so a draw beside it is kept, and read, once. Where any argument hands a draw to a helper
(`REDUCE(1,2,RANDBETWEEN)`), the call keeps main's rule entirely (`letNamesAreValues`): the lift reads such a helper
apart from its argument, so a kept LET beside it could be read again (`EDATE(LET(f,RAND(),3),RAND()>0)`). A LET inside a larger argument (`LET(f,RAND(),3)+1`) keeps main's rule, since only a whole
argument is kept and a read of the larger one could draw it again. Every other call keeps its rule; the scan's
stopping rule is unchanged.

## Left out

A ToolPak call with a draw handed to a helper in any argument reads as on main, LET arguments included
(`EDATE(LET(f,RAND(),3),IF(TRUE,REDUCE(1,2,RANDBETWEEN),0))`).

`EDATE(TRUE,LET(f,RAND(),3))` draws once before refusing, where `EDATE(TRUE,RAND())` draws nothing; that is the
early-refusal path and predates this change.

Where a drawing argument follows the logical, the call now refuses before drawing it
(`WORKDAY(LET(f,RAND(),3),TRUE,OFFSET(A1,RAND(),0))` draws once), as `refusedFrom` stops at the logical; the same call
with the LET outside, or with `RAND()*100` in its place, draws that argument too. The answer (#VALUE!) agrees.
A LET inside a larger argument before a logical (`EDATE(LET(f,RAND(),3)+1,TRUE)`) still reads the logical as 1, as on
main.

## Unchanged elsewhere

The change is reached only for a ToolPak call. An old-against-new run over ToolPak and other calls with LET arguments
in each place differs only where the new answer and draws equal the LET bound outside the call, but for the
drawing-argument-after-the-logical case above, where only the inner call's error agrees (an enclosing IFERROR then
takes a different next draw); the generated suite
in `tests/engine/test_toolpakLogicalAfterDraw.ts` now draws LET arguments too.
