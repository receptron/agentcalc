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

- `ifDecisionsAhead.ts` (pure) `conditionsDecidedAhead`: the IF conditions of a call to decide before its lift. The
  rule lists what is permitted and rejects some formulas that would be safe, on purpose. Permitted only: each such
  argument one IF written whole as `IF(condition, array, array)`, the condition one comparison of `RAND()` and finite
  number literals (a logical, never an error or a table), the two arrays constants of one shape; the first lifted call
  operand that may answer anew a whole argument written once in the call, after them; every other argument, before or
  after, answering alike. `withConditionsDecided` writes each such condition as the logical it answered.
- `evaluator.ts`: before the lift, each such condition is calculated in written order and the call is calculated again
  with it written as `TRUE` or `FALSE`, carrying any value read ahead for the call to the rewritten text, as the
  reference rewrite before it does. So every reader of the IF, whole or by its decision, takes that decision, and the
  later argument the next draw.

Review narrowed the rule twice. Round 1: a literal past the doubles made the comparison #NUM!; an IF of one or four
arguments is #ERROR!; a draw beside the operand in its argument was moved; a scalar IF where the call reads a range is
not calculated by the call, so deciding it added a draw. Round 2, the third finding on this rule, turned it into the
permitted list above: a later operand inside a larger argument was drawn again, a scalar branch is coerced where LET
errs, branches of two shapes spill differently, and a drawing argument after the operand is drawn per row (#575).

A first version read the whole IF ahead into the call's kept operands; SMALL, LARGE and PERCENTILE read a choice by its
decision, calculating the condition through the handed table reader, so the kept value was never asked for and the
condition was drawn twice.

## Left out

- CHOOSE, IFS, SWITCH and other choosers, and every IF or call outside the permitted list (another condition, a scalar
  or reference branch, branches of two shapes, a later operand inside a larger argument, another drawing argument): as
  on main.
- Where the written form and its LET form already differ on main (an INDEX row read through a LET-bound `SORT(…)`
  answers one cell where the written call spills the row), the decided call answers as the written form does.
- Over an array, a lifted call still calculates other drawing arguments once per element (#575); a decided IF condition
  is written in, so it is no longer drawn per element.

## Verification

- `tests/engine/test_ifDecisionsAhead.ts`: the permitted rule both ways, including abnormal text.
- `tests/engine/test_ifDecisionDrawOrder.ts`: the issue's formulas and their siblings against the LET form, red on
  main's source.
- Differential over generated formulas, main against the branch, with main's LET form as the expected answer.
