# test: a call over a LET name bound to an error, nested in numeric functions, reads once per level (#920)

## Problem

#920 (filed from #917's review, on an intermediate head that marked one-value holds): with `d` bound to an error,
`=LET(d,NA(),INT(…INT(IF(ISNA(d),A11,A1)&"!")…))` and the `ISERROR(ABS(d))` form ran the `INT` handler a number of
times doubling per level, where the binding written in place runs it once per level.

## Finding

Fixed on main by #917 (merge 3e0684034), which dropped the marking approach and instead reads an operand whose probe
failed or answered an error, drawing nothing, once (`KeptFailures`, `operandKeeper`). At its first parent the issue's
rows double per level for `NA()`, `#N/A`, `1/0` and `"a"*1`; at the merge and on main each runs once per level and
answers as in place. A wider sweep on main (wrappers `INT`, `ABS`, `ROUND`, `LEN`, `N`; choice, catcher, `ERROR.TYPE`
and bare cores; written, failed, reference and missing-sheet errors; bindings and cores that draw) found no row growing
per level and no answer or draw count differing from the in-place form.

## Change

Test only: `tests/engine/test_liftFailureReadOnce.ts` pins the issue's two cores over written, failed and drawing error
bindings at two depths: the `INT` handler runs once per level held and in place, both answer `#VALUE!`, and the held
form draws as often as the in-place form. #917's existing rows bind only non-error values.

## Not in scope

A held name under an inner call, `ABS(ABS(d)&"!")`, runs the inner `ABS` once more than in place, for any binding
(numbers too). That excess is constant, not per level, and is not about errors.
