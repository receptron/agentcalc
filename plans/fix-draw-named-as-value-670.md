# fix: a drawing function written as a value counts as a draw (#670)

## Problem

`answersAlike.ts` `evaluatesAlike` decides whether a text answers alike, so that a read ahead (range settlement in
`argumentReadAhead.ts` / `rangeArguments.ts`, the reference and blank-choice readers) may calculate it before the call
holding it. It looked only at names called (`RAND()`). A drawing function written as a value and called through
something else, bound by `LET` (`LET(ABS,RAND,ABS())`) or handed in brackets (`REDUCE(1,{100},(RANDBETWEEN))`), was
missed: the text was read ahead and then calculated again, drawing twice
(`=MATCH(ABS(1),LET(ABS,RAND,IF(ABS()>0.4,{1;2},{2;1})),0)&"|"&RAND()` answered from the third draw).

## Fix

`evaluatesAlike` refuses a text that writes a function answering anew (RAND, RANDBETWEEN, RANDARRAY, NOW, TODAY) or a
sampler as a value: the whole name, not followed by its call's `(` or a sheet's `!`, not after a `!`, outside literals.
The rule is stated as what it permits: every draw a text may make is one written as a call. A text the rule refuses is
calculated where it stands, as on main for a draw written as a call.

## Scope

The shared check every read-ahead asks. It is conservative: a name bound by `LET` that happens to be spelled `RAND` is
read as a draw too, which only defers a calculation.

## Tests

`tests/engine/test_drawNamedAsValue.ts`: the rule both ways (refused forms; literals, sheet names, longer names
accepted), and the issue's rows answering and drawing as their LET forms do under scripted draws.

## Left open

A differential over generated lookups and conditional sums whose table choice holds such a draw
(`SUMIF(IF(REDUCE(1,{100},(RANDBETWEEN))>0.4,{1;2},{2;1}),1)`, `XLOOKUP(1,CHOOSE(1+(LET(ABS,RAND,ABS())>0.4),…),…)`)
finds them drawing fewer times than on main but still more often than the same formula with the draw written as a call:
the computed range readers (`computedRangeReads.ts`) and a `LET`-bound function's value (`let-lambda.ts`) read it
again. Those readers are a separate change; this PR is part of #670.
