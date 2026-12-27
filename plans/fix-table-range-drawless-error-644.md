# Fix: a drawing range argument that may answer a table, deciding without a draw, loses its error (#644, part)

## Problem

`=COUNTBLANK(IF(TRUE,1/0,IF(RAND()>0,{1;2},1)))` and the issue's SUMIF answered 0 where the argument is `#DIV/0!`.
#603 settles a drawing range argument where it is read only when it answers no table (`settlesWhereRead`); the
readers evaluate a table-capable argument themselves and drop a one-value error that is repeated or sits beside a
callback. Settling such arguments in general was tried in #580 and reverted (shapes, blanks, reference pickers,
`SEQUENCE(0)` errors, the identity of a picked draw).

## Approach

Settle nothing new. Where the drawing argument is a whole IF decided by a written TRUE or FALSE, and the operand it
selects is written only in numbers, written errors, `NA()`, arithmetic and brackets (`selectedScalarOperand.ts`, pure),
that operand answers one value, draws nothing and reads nothing. `rangeSettlement.ts` reads it alone
(`selectedError`); when it is an error, the call fails with it, at the same point a settled argument's error would
(after `readsFirstAt` permits it and after an earlier argument's error, which still answers first). Any other value,
and every other argument, keeps the readers' path, so shapes, blanks, pickers and draws are unchanged.

## Scope left open

A selected operand naming a cell, a reference or a table (`IF(TRUE,A1/0,…)`, `IF(TRUE,{1;2}/0,…)`), a decider that is
not a written logical, and a choice decided by a draw keep main's reading.

## Tests

`tests/engine/test_selectedRangeError.ts`: the issue's rows with RAND, RANDBETWEEN and REDUCE; FALSE and arithmetic
operands; earlier-error precedence both ways; probes around the call; main's answers and draws for the readers' cases
#580 broke (references, TAKE, XLOOKUP, `SEQUENCE(0)`, array errors, tables, draws); the pure rule both ways.
