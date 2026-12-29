# fix: a drawing IF table is decided ahead of a later argument the lift probe reads (#659, IF only)

## Problem

A call lifted over a later argument (SMALL's k, INDEX's row, MATCH's match type, …) calculates that argument first, to
learn whether it answers a table. When it is a call answering a table read as one value (`INDEX(1+0*RAND()+{0},1)`,
`SORT(1+0*RAND())`) and draws, it took the cell's first draw, and an earlier drawing table argument
(`IF(RAND()<t,{1;2},{3;4})`) the second, where the same arguments bound by LET in written order draw the table first.

## Scope

The owner chose to fix only the IF decision: the drawing-order problem as it shows through IF. Other choosers (CHOOSE,
IFS, SWITCH, IFERROR, …) and every other drawing argument read ahead of the probe stay as on main.

## Change

- `ifDecisionsAhead.ts` (pure) `conditionsDecidedAhead`: the IF conditions of a call to decide before its lift.
  Permitted only: an argument that is one IF written whole with two or three arguments, answering no reference
  (`answersNoReference`), its condition one comparison of `RAND()` and finite number literals (a logical, never an
  error or a table), its other arguments answering alike and, at a place the call reads as a range
  (`rangeArgumentPlaces`), both written as array constants; every other argument written before the first lifted call
  operand that may answer anew answers alike, nothing else in that operand's own argument may answer anew, and no
  lifted operand before it may answer anew. `withConditionsDecided` writes each such condition as the logical it
  answered.
- `evaluator.ts`: before the lift, each such condition is calculated in written order and the call is calculated again
  with it written as `TRUE` or `FALSE`, carrying any value read ahead for the call to the rewritten text, as the
  reference rewrite before it does. So every reader of the IF, whole or by its decision, takes that decision, and the
  later argument the next draw.

Review round 1 narrowed the rule: a literal past the doubles made the comparison #NUM!; an IF of one or four arguments
is #ERROR! where a decided one was not; a draw beside the operand in its argument was moved; a scalar IF where the call
reads a range is not calculated by the call at all, so deciding it added a draw.

A first version read the whole IF ahead into the call's kept operands; SMALL, LARGE and PERCENTILE read a choice by its
decision, calculating the condition through the handed table reader, so the kept value was never asked for and the
condition was drawn twice.

## Left out

- CHOOSE, IFS, SWITCH and other choosers, a condition that is anything else (arithmetic, `RANDBETWEEN`, `NOT`, a cell,
  a literal past the doubles), an IF whose other arguments draw, and an IF of scalars where the call reads a range: as
  on main.
- Over an array, a lifted call still calculates other drawing arguments once per element (#575); a decided IF condition
  is written in, so it is no longer drawn per element.

## Verification

- `tests/engine/test_ifDecisionsAhead.ts`: the permitted rule both ways, including abnormal text.
- `tests/engine/test_ifDecisionDrawOrder.ts`: the issue's formulas and their siblings against the LET form, red on
  main's source.
- Differential over generated formulas, main against the branch, with main's LET form as the expected answer.
