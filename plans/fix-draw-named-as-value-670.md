# fix: a draw bound whole by LET or in grouping brackets counts as a draw (part of #670)

## Problem

`answersAlike.ts` `evaluatesAlike` decides whether a text answers alike, so that a read ahead (range settlement in
`argumentReadAhead.ts` / `rangeArguments.ts`, the reference and blank-choice readers) may calculate it before the call
holding it. It looked only at names called (`RAND()`). A drawing function handed on as a value and called through
something else, bound by `LET` (`LET(ABS,RAND,ABS())`) or in grouping brackets (`REDUCE(1,{100},(RANDBETWEEN))`), was
missed: the text was read ahead and then calculated again, drawing twice
(`=MATCH(ABS(1),LET(ABS,RAND,IF(ABS()>0.4,{1;2},{2;1})),0)&"|"&RAND()` answered from the third draw).

## Fix

`evaluatesAlike` refuses a text in which a function answering anew (RAND, RANDBETWEEN, RANDARRAY, NOW, TODAY) or a
sampler is the whole value a LET binds, or stands alone in brackets no function name opens (a grouping, or an
invocation's argument as in `LAMBDA(ABS,ABS())(RAND)`). A text writing a structured reference (a `[` outside its strings) is read whole instead:
any drawing name not called counts, as its brackets and escapes may hide where a name stands (so a table named `RAND` is
refused too, on purpose). A name counts only in an ASCII spelling the evaluator calls. A text it refuses is read as a draw is, never ahead: where it stands,
or, at a range place before a later range error, not at all, as a draw inside a LET or LAMBDA is there on main (#698).

A bare name as a helper's callback (`REDUCE(1,{100},RANDBETWEEN)`) is left as on main, except in a text writing a
structured reference, which the whole-text reading refuses: `handedDrawStarts`
(drawnOperands.ts) already takes it in written order, and existing suites pin that order. The bracketed form is not
one `handedDrawStarts` recognises, so refusing it here handles it once.

`enclosingCalls` and the spoken-token reading move from drawnOperands.ts to tokenCallees.ts unchanged, so both
readers share them.

## Tests

`tests/engine/test_drawNamedAsValue.ts`: refused forms (LET-bound, bracketed, a clock, a sampler), accepted forms (a
literal, a sheet's name, a longer name, a call's argument, a LET's name or result), the forms left as on main, and the
issue's rows answering and drawing as their LET forms do under scripted draws, and the order of the bracketed callback's
draw against the table's.

## Left open

- #809: a position that draws loses its cell's blankness in `ISBLANK(INDEX(…))` and the other blank checks
  (`ISBLANK(INDEX(A1:A2,1+0*RAND()))` with A1 blank is FALSE); a form this PR refuses now answers as that call form does, and so does a spelling a LET has bound to a value
  (`ISBLANK(INDEX(A1:A2,SUM(LET(RAND,1,(RAND)))))`), which the rule refuses on purpose.
- #698: at a range place before a later range error a refused form is skipped, its error and draw lost
  (`SUMIF(LET(ABS,RAND,IF(ABS()<2,NA(),1)),1,#REF!)` is `#REF!`, no draw), as `SUMIF(LET(x,RAND(),IF(x<2,NA(),1)),1,#REF!)` is on main.
- In #670: a draw reached through a calculation that answers a function (`LET(ABS,IF(TRUE,RAND,ABS),ABS())`): it draws when
  evaluated and still passes the check.
- The computed range readers (`computedRangeReads.ts`) and a `LET`-bound function's value (`let-lambda.ts`) read such a
  table again: a differential over generated lookups and conditional sums
  (`SUMIF(IF(REDUCE(1,{100},(RANDBETWEEN))>0.4,{1;2},{2;1}),1)`) finds them drawing fewer times than on main but more
  often than the same formula with the draw written as a call.
