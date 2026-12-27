# Fix: a ToolPak function refuses a logical after a LET argument binding a draw or the clock (#708)

## Problem

`EDATE(LET(f,RANDARRAY(3),ROWS(f)),TRUE)` and `EDATE(LET(f,NOW(),3),TRUE)` answered 34, reading TRUE as 1, where the
same call without the LET, or with the LET outside it, refuses the logical (#VALUE!). The refusal scan
(`toolpakLogicalRefusal.ts`) stops at the first argument not read ahead, since it may be an error that answers first.
A drawing argument is read ahead only when the call keeps its value (`drawnArgumentKeys`, `computedRangeReads.ts`),
and a bare name in it was taken for a callback the call may invoke, so a LET's own names refused the keep.

## Fix

The rule names what is permitted (`letNamesAreValues`): a ToolPak function, which takes no callback, with exactly one
argument that is not a plain value (no call, a range end's included, and no bare name: literals, references, operators), that argument one
LET written whole that answers no union. There `keepsDrawnNames` accepts a bare name the LET binds that is spelled as
no built-in, as `callsOnlyPureFunctions` does; its other checks (calls `keptCall` permits, `keepsOperand`) still apply.
Where the scan reaches it in a scalar place (`readsAhead`), the argument is then read once ahead, kept for the call,
and the scan goes on to the logical; the array-place and early-stop cases keep their reads as on main
(`WORKDAY({1;2},1,LET(f,RAND(),3))`, `GCD(TRUE,LET(f,RAND(),3))`). The sibling checks
(`operandKeeper`, `keepsDrawnArgument`) are unchanged. Every other call keeps main's rule; the scan's stopping rule is
unchanged.

## Left out

Every call outside that shape reads as on main, its logical read as 1 included: a draw or a call in another argument
(`EDATE(LET(f,RAND(),3),RAND()>0)`, `WORKDAY(LET(f,RAND(),3),TRUE,LET(g,1,2))`), a LET inside a larger argument
(`LET(f,RAND(),3)+1`, since only a whole argument is kept), a LET that may answer a union (its probe reads it apart from
the kept read), and a LET naming its own built-in spelling (`LET(SUM,RAND(),…)`).

`EDATE(TRUE,LET(f,RAND(),3))` draws once before refusing, where `EDATE(TRUE,RAND())` draws nothing; that is the
early-refusal path and predates this change.

## Unchanged elsewhere

An old-against-new run over ToolPak and other calls with LET arguments in each place, beside plain values, draws,
helpers, unions and other LETs, differs only where the new answer and draws equal the LET bound outside the call. The
generated suite in `tests/engine/test_toolpakLogicalAfterDraw.ts` draws LET arguments too.
