# fix: a catcher beside `:` whose first argument folds a draw by REDUCE reads as the direct draw (part of #689)

## Problem

With A1 = 1 and A2:A3 blank, `=SUM(IFERROR(REDUCE(1,{1},RANDBETWEEN)/0,A2):A3)` answered `#VALUE!`. The same draw bound by
`LET` (`=LET(d,REDUCE(1,{1},RANDBETWEEN),SUM(IFERROR(d/0,A2):A3))`) answers 0, as does the direct draw
`IFERROR(RANDBETWEEN(1,1)/0,A2):A3` since #715.

The catcher's range-end reading (`passedReference.ts` `calculatedFallbackPassed`) declines a catcher lifted over a
table. It asked `liftedOperands`, which counts the REDUCE call as a table. The evaluator itself asks `liftedOnce`: a
REDUCE folding RAND or RANDBETWEEN from a literal answers one value (`oneValueFolds.ts`), so the call is not lifted and
reads the fold once.

The contract is the direct draw's reading (`IFERROR(RANDBETWEEN(1,1)/0,A2):A3`, #715), which equals LET binding the fold
where the fold answers a value. A fold failing to an error it catches (`REDUCE(2,{1},RANDBETWEEN)`, RANDBETWEEN(2,1))
passes the fallback reference, as the direct `IFERROR(RANDBETWEEN(2,1),A2):A3` does; LET binding a caught error answers
`#VALUE!` there, drawing or not (`LET(d,SQRT(-1),…)`), a LET reading left as it is.

## Change

`answeredReferences.ts` `passingReader`'s `liftsOverTable` asks `liftedOnce`, the evaluator's own lift decision, so a
catcher the evaluator does not lift is read as it is evaluated: from one calculation of its first argument.

## Left out (rest of #689)

- A catcher truly lifted over a table: `RANDARRAY(1)/0`, `SEQUENCE(1)*RAND()/0`, and a fold beside another draw
  (`REDUCE(…)/0+RAND()`, which `withoutOnlyOneValueFolds` leaves lifted).
- A fold through a LAMBDA (`REDUCE(1,{1},LAMBDA(a,b,RANDBETWEEN(a,b)))`), which `isOneValueFold` does not take.
- A fallback of more than one cell, and two drawing catchers as both ends of one range.

## Tests

`tests/engine/test_catcherDrawnRangeEnd.ts`: each fold form against the same draw bound by `LET`, answer and draws; a
failing fold against the direct failing draw; and the forms left out at main's answer.
