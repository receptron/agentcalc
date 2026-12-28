# fix: a call over a one-value held name lifts nothing, as its text written in place (#893)

## Problem

After #891 a held value marked as answering one value (`oneValueHolds.ts`) is no array operand of a choice, but a call
over it (`ABS(d)`, `NOT(d)`) still was, and so was the name itself as the operand of an elementwise function
(`INT(d&"!")`). The outer numeric function was lifted, its probe failed on the error, and its handler read the argument
again, so a nest of such functions doubled its work per level. A choice deciding by `NOT(t)` was also lifted over every
argument, answering the paired shape where the binding's text written in place answers the chosen argument's.

## Rule

Stated as what is permitted; everything else reads as on main.

A held value is **lift-free** (`oneValueHolds.ts` `isLiftFreeHold`) only while all three hold:

1. main marks it as answering one value (`writesOneValue` in `let-lambda.ts`). The mark is computed with every
   lift-free hold read as a lift reads any other (`withLiftFreeHoldsLifted`), so the set of marked holds, and the #891
   choice decisions that read it (`isChoosingOperand`), are exactly main's. A name bound to a calculation over a lift-free
   name (`t = SQRT(d)`, `NOT(s)`, `COUNTIF(A1:A3,d)`, `ROW(d)`) is marked only where main marks it.
2. its value is a number, text or logical. An error or a blank is never lift-free: a written error (`#N/A`) and a failed
   call (`NA()`) take the draws after them differently written in place, and a hold cannot tell them apart.
3. no hold that is not lift-free has been calculated from it (`revokeLiftFreeHoldsIn`): once `t = SQRT(d)` keeps main's
   reading, `d` does too, so no calculation reads `d` as written in place beside a `t` read as on main.

Each lift decision in `registry.ts` (an elementwise or partly elementwise function, and `ROW`/`COLUMN` asking their
argument's table question through `liftsAsTable`) lifts over the operands that are not lift-free holds, and over none
where all are; a lift-free hold is read whole in every element, as its value written in place is no operand. A draw
spread once over a lift (`drawnOperands.ts` `liftedSpreadingDraws`) counts the tables of its call the same way. Since
the decision is recursive, a call over lift-free holds alone (`ABS(d)`) is no array operand of the call around it, at
every level, without rescanning.
`CALL_NAMES.answersTable` for `LET.VALUE` itself is unchanged, since how `SUM` or `AGGREGATE` reads a name written whole
as an argument depends on it (#764).

## Tests

- `tests/engine/test_heldDeciderErrorNesting.ts`: a name inside another call in the decider or an answer, beside the
  choice, and alone, bound to a literal and to a draw, nested in `ABS` and `INT`: the wrapper's handler runs as often
  as with the value written in place, which is once a level.
- `tests/engine/test_heldDeciderShape.ts`: the same placements under shape readers answer and draw as the binding's text
  written in place, for one-value and table-capable bindings; a draw after a held name inside a call beside a table, or
  after a held written error, draws as written in place. Both directions of the rule: a second name bound to a calculation
  over a lift-free name, and a held error, read as on main (values pinned from main); a call over a lift-free name, alone
  or through a second name main marks (`t = d+1`), reads as its value written in place. A name read whole beside a table
  in the same call (`ROUND(ABS(d+RAND())+d,{0;0})`) draws as its value written in place; a name a later binding that is
  not lift-free was calculated from reads as on main; the mark is released with its hold and restored after a throwing
  suspended read.
- `test_heldDeciderErrorNesting.ts` also asks once about a call beside a range and a held value nested in choices.

- `tests/engine/test_catcherValueRangeEnd.ts`: a draw beside an elementwise call of a name (`RAND()/SQRT(d)`) in a
  catcher beside `:` was pinned as main held it back; it now draws as with the value written in place, beside the bare
  name's case.

The first two fail on main.
