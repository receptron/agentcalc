# test: the issue's rows of a call over a LET name bound to an error read once per level (part of #920)

## Problem

#920 (filed from #917's review, on an intermediate head that marked one-value holds): with `d` bound to an error,
`=LET(d,NA(),INT(…INT(IF(ISNA(d),A11,A1)&"!")…))` and the `ISERROR(ABS(d))` form ran the `INT` handler a number of
times doubling per level, where the binding written in place runs it once per level.

## Finding

Fixed on main by #917 (merge 3e0684034), which dropped the marking approach and instead reads an operand whose probe
failed or answered an error, drawing nothing, once (`KeptFailures`, `operandKeeper`). At its first parent the issue's
rows double per level for `NA()`, `#N/A`, `1/0` and `"a"*1`; at the merge and on main each runs once per level and
answers as in place. A sweep on main over wrappers `INT`, `ABS`, `ROUND`, `LEN`, `N`, choice, catcher, `ERROR.TYPE` and
bare cores, and written, failed, reference and missing-sheet errors found no row growing per level.

## Still open under #920 (found in review, unchanged here)

- An operand naming a chart, even one never called (`IF(ISERROR(d+IF(FALSE,SPARKLINE(A1),0)),A11,A1)&"!"`), is never
  kept (`keepsOperand` refuses a chart name), so it still doubles per level held, for a number binding too, where the
  in-place form reads once per level.
- A draw after a held error in the same operand (`=LET(d,NA(),IFERROR(d+RAND(),RAND()))`) is taken, as after a written
  `#N/A`, where `NA()` written in place stops before it: the held value cannot tell a failed call from a written error.
  This differs without any nesting, so it is the issue's draw-order expectation, not its per-level cost.

## Change

Test only: `tests/engine/test_liftFailureReadOnce.ts` pins the issue's two cores over written, failed and drawing error
bindings at two depths: the `INT` handler runs once per level held and in place, both answer `#VALUE!`, and the held
form draws as often as the in-place form (its draw is inside the binding). #917's existing nesting rows bind only
non-error values.

## Not in scope

A held name under an inner call, `ABS(ABS(d)&"!")`, runs the inner `ABS` once more than in place, for any binding
(numbers too). That excess is constant, not per level, and is not about errors.
