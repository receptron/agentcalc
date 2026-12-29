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
  rule lists what is permitted and rejects some formulas that would be safe, on purpose. Permitted only: a call that
  answers one value for one value read (`SMALL`, `LARGE`, `PERCENTILE`, `QUARTILE` and their `.INC`/`.EXC` forms,
  `MATCH`, `XMATCH`, `VLOOKUP`, `HLOOKUP`); each decided argument one IF written whole as `IF(condition, array, array)`,
  the condition one comparison of `RAND()` and finite number literals (a logical, never an error or a table), the two
  arrays constants of one shape; the call's only lifted operand a whole argument written once, after them, and written
  so it cannot fail; every other argument answering alike; and the call written within no argument of another call
  being calculated, only operators around it (`undecidedArgumentsOf`, opened per call in `undecidedReaders.ts`, fail
  closed): an enclosing call may read it as a range, retry it over an array or catch it, and a decided call failing or
  drawn again there answers otherwise than main. `withConditionsDecided` writes each condition as the logical
  it answered.
- `succeedingOperand.ts` (pure) `isSucceedingOperand`: `SORT(sum)` or `INDEX(sum, 0 or 1)`, the sum built from `+`,
  `-` and `*` over `RAND()`, bounded number literals and at most one numeric array constant.
- `evaluator.ts`: before the lift, each such condition is calculated in written order and the call is calculated again
  with it written as `TRUE` or `FALSE`, carrying any value read ahead for the call to the rewritten text, as the
  reference rewrite before it does. So every reader of the IF, whole or by its decision, takes that decision, and the
  later argument the next draw.

Review narrowed the rule twice. Round 1: a literal past the doubles made the comparison #NUM!; an IF of one or four
arguments is #ERROR!; a draw beside the operand in its argument was moved; a scalar IF where the call reads a range is
not calculated by the call, so deciding it added a draw. Round 2, the third finding on this rule, turned it into the
permitted list above: a later operand inside a larger argument was drawn again, a scalar branch is coerced where LET
errs, branches of two shapes spill differently, and a drawing argument after the operand is drawn per row (#575).
Round 3 narrowed the list: a later operand that fails is calculated again by the caller that catches it, so the
decision was drawn again; another lifted operand failing first stopped the call before either draw; INDEX's row read
through LET answers one cell where the written call spills it; and a brace pair around anything else passed for a
constant. Round 4: a drawing element hidden in a brace pair, and a recursive operand scan. Round 5: COUNTBLANK around a
decided call; the owner chose to leave a call read by COUNTBLANK as on main. Round 6: that argument is compared as the
evaluator reads it (outer brackets, unary `+`, logicals and `%` rewritten). Round 7: the same failure leaked through a
larger argument and through every other range reader. Answering the decided call's failure as a value was tried first
and does not match: the reader fails on a drawing call's error value too, and main's call never failed (it read the
other draw). So no call within any range argument of an enclosing reader is decided. Round 8: a range
place the map lacks (COUNTUNIQUEIFS), and an enclosing call retried over an array (`INT(…)+{1;2}` under IFERROR)
drawing the decision again; so no call written within any argument of another call is decided. Round 9: a reader is matched only in the cell it is open
in, so a cell another cell reads answers as it does alone, whatever the caller writes. An inlined LAMBDA argument
(`LAMBDA(x,x+x)(…)`) is duplicated before any reader opens; it draws twice on main too and is left as it is. Round 10: each coordinate of the reader's cell is pinned, directly
(`test_undecidedReaders.ts`) and through a caller on the next row and on another sheet.

A first version read the whole IF ahead into the call's kept operands; SMALL, LARGE and PERCENTILE read a choice by its
decision, calculating the condition through the handed table reader, so the kept value was never asked for and the
condition was drawn twice.

## Left out

- CHOOSE, IFS, SWITCH and other choosers, and every IF or call outside the permitted list (another condition, a scalar
  or reference branch, branches of two shapes, a later operand inside a larger argument or one that may fail, another
  lifted or drawing argument, `INDEX` and every call not listed): as on main.
- Over an array, a lifted call still calculates other drawing arguments once per element (#575); a decided IF condition
  is written in, so it is no longer drawn per element.

## Verification

- `tests/engine/test_ifDecisionsAhead.ts`: the permitted rule both ways, including abnormal text.
- `tests/engine/test_ifDecisionDrawOrder.ts`: the issue's formulas and their siblings against the LET form, red on
  main's source.
- Differential over generated formulas, main against the branch, with main's LET form as the expected answer.
