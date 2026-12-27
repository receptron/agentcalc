# Fix: a ToolPak function refuses a logical after a LET argument binding a draw or the clock (#708)

## Problem

`EDATE(LET(f,RANDARRAY(3),ROWS(f)),TRUE)` and `EDATE(LET(f,NOW(),3),TRUE)` answered 34, reading TRUE as 1, where the
same call without the LET, or with the LET outside it, refuses the logical (#VALUE!). The refusal scan
(`toolpakLogicalRefusal.ts`) stops at the first argument not read ahead, since it may be an error that answers first.
A drawing argument is read ahead only when the call keeps its value (`drawnArgumentKeys`, `computedRangeReads.ts`),
and a bare name in it was taken for a callback the call may invoke, so a LET's own names refused the keep.

## Fix

The rule names what is permitted (`letNamesAreValues`): a ToolPak function, which hands no callback, where every
argument that is not one LET call written whole neither draws nor may hand a callback, no LET argument hands a draw to
a helper, and one argument at most draws. There, `keepsDrawnNames` accepts a bare name a whole LET binds that is
spelled as no built-in, as `callsOnlyPureFunctions` does, and no sibling check (the kept keys, `operandKeeper`,
`keepsDrawnArgument`) takes such a LET for a callback. The drawing argument is then read once ahead, kept for the
call, and the scan goes on to the logical. Every other call, ToolPak or not, keeps main's rule; the scan's stopping
rule is unchanged.

## Left out

A ToolPak call outside the permitted shape reads as on main: a draw in another argument
(`EDATE(LET(f,RAND(),3),RAND()>0)`, `COUPNUM(LET(f,1,3),46000,3,RANDARRAY(1)+0)`), a draw handed to a helper
(`EDATE(LET(f,RAND(),3),REDUCE(1,2,RANDBETWEEN))`), or a LET inside a larger argument (`LET(f,RAND(),3)+1`, since only a
whole argument is kept). Each such logical is still read as 1, as on main.

`EDATE(TRUE,LET(f,RAND(),3))` draws once before refusing, where `EDATE(TRUE,RAND())` draws nothing; that is the
early-refusal path and predates this change.

Where a drawing argument follows the logical, the call now refuses before drawing it
(`WORKDAY(LET(f,RAND(),3),TRUE,OFFSET(A1,RAND(),0))` draws once), as `refusedFrom` stops at the logical; the same call
with the LET outside, or with `RAND()*100` in its place, draws that argument too. The answer (#VALUE!) agrees.

## Unchanged elsewhere

The change is reached only for a ToolPak call. An old-against-new run over ToolPak and other calls with LET arguments
in each place differs only where the new answer and draws equal the LET bound outside the call, but for the
drawing-argument-after-the-logical case above, where only the inner call's error agrees (an enclosing IFERROR then
takes a different next draw); the generated suite
in `tests/engine/test_toolpakLogicalAfterDraw.ts` now draws LET arguments too.
