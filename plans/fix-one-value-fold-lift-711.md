# fix: a one-value fold compared in a function's argument draws once (#711)

## Problem

A function's argument that is an expression over a `REDUCE` handing `RAND` or `RANDBETWEEN` by name from a literal
(`=IF(REDUCE(1,{100},RANDBETWEEN)>50,1,4)`, `=ABS(REDUCE(…)>50)`) drew the helper twice: the lift probe
(`evaluateCallOverArrays`) calculated the fold as an operand that may answer a table, found one value, kept nothing,
and the call calculated the argument again. `=RAND()+IF(REDUCE(1,{100},RANDBETWEEN)>50,1,4)` so differed from the same
formula with the fold bound by `LET`.

## Approach

`oneValueFolds.ts` already proves such a fold answers one value (`withoutOneValueFolds`). `withoutOnlyOneValueFolds`
drops the lift in `evaluateReferenced` where every operand the call would lift over is such a fold written whole, so the
call reads its argument once, as `LET` binding the fold does. Where any other operand may answer a table (an array
constant, a range, another call) the lift stays as it was, since without it the fold would be calculated per element.

## Scope

Left as main reads it: a fold beside a table (`SUM(IF(REDUCE(…)>{50;60},1,4))`), an array start, and a callback other
than a draw by name (`LAMBDA(a,b,RANDBETWEEN(a,b))`), which `withoutOneValueFolds` does not prove one-valued.

## Tests

`tests/engine/test_oneValueFoldLift.ts`: the pure predicates both ways; each reported shape and the issue's formula with
a later `&"|"&RAND()` against its `LET`-bound form, answer and draws; main's answers for the shapes left as they were.
