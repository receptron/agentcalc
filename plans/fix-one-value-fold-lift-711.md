# fix: a one-value fold compared in a function's argument draws once (#711)

## Problem

A function's argument that is an expression over a `REDUCE` handing `RANDBETWEEN` by name from a literal
(`=IF(REDUCE(1,{100},RANDBETWEEN)>50,1,4)`, `=ABS(REDUCE(…)>50)`) drew the helper twice: the lift probe
(`evaluateCallOverArrays`) calculated the fold as an operand that may answer a table, found one value, kept nothing,
and the call calculated the argument again. `=RAND()+IF(REDUCE(1,{100},RANDBETWEEN)>50,1,4)` so differed from the same
formula with the fold bound by `LET`.

## Approach

`oneValueFolds.ts` already proves such a fold answers one value (`withoutOneValueFolds`); it now also takes the name
in one pair of brackets (`(RANDBETWEEN)`), as LAMBDA's argument reading does. `withoutOnlyOneValueFolds` drops the lift
(`liftedOnce.ts`) where the one operand the call would lift over is its only such fold, written whole, and nothing else in
the call may answer anew, so the call reads its argument once, as `LET` binding the fold does.

## Scope

Left as main reads it:

- a fold beside a table (`SUM(IF(REDUCE(…)>{50;60},1,4))`): without the lift it would be calculated per element;
- a call with another drawing argument (`BASE(REDUCE(…),2,RAND())`): a handler may read that argument first, and the
  lift's probe is what reads the fold in its turn;
- a second fold (`BASE(REDUCE(…),2,REDUCE(…)*0)`, `MAX` of two), another drawing argument a handler may read first;
- an array or cell start and a callback other than a draw by name.

Still open in #879: AGGREGATE's reference form, which reads its arguments again; later scalar draws beside the call
(`RAND()+IF(…)&"|"&RAND()`); `ROWS`/`COLUMNS`; a cell start; a fold beside `SEQUENCE(1)`; a draw handed through a
LAMBDA parameter.

## Tests

`tests/engine/test_oneValueFoldLift.ts`: the pure predicates both ways; each reported shape against its `LET`-bound
form on the engine's own stream (answer) and by counted draws; the shapes left as they were.
