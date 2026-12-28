# fix: a call over a one-value held name lifts nothing, as its text written in place (#893)

## Problem

After #891 a held value marked as answering one value (`oneValueHolds.ts`) is no array operand of a choice, but a call
over it (`ABS(d)`, `NOT(d)`) still was, and so was the name itself as the operand of an elementwise function
(`INT(d&"!")`). The outer numeric function was lifted, its probe failed on the error, and its handler read the argument
again, so a nest of such functions doubled its work per level. A choice deciding by `NOT(t)` was also lifted over every
argument, answering the paired shape where the binding's text written in place answers the chosen argument's.

## Rule

Each lift decision in `registry.ts` (an elementwise or partly elementwise function, a choice's deciding arguments, a
choice answering a table) skips an array operand that is a held value marked as answering one value, as its text written
in place would be no array operand. A call lifts only where another of its operands may, and then over the same operands
as before. Since the decision is recursive, a call over such holds alone (`ABS(d)`) is itself no array operand of the
call around it, so the rule reaches every level without rescanning. `ROW` and `COLUMN`, which decide their own table
question from their argument (`reference-math.ts` `spansSeveral`), ask it the same way (`liftsAsTable`); no other
function's own table question reads an argument's table-ness.
A held error is not skipped by these new decisions (`isLiftFreeHold`): a written error (`#N/A`, `"a"*1`) takes a
draw after it as written in place, a failed call (`NA()`) does not, and the hold cannot tell the two apart, so a held
error is read as on main. The choice decisions from #891 keep their rule (`isChoosingOperand`). The mark is still read only in the lift decisions;
`CALL_NAMES.answersTable` for `LET.VALUE` itself is unchanged, since how `SUM` or `AGGREGATE` reads a name written whole
as an argument depends on it (#764).

## Tests

- `tests/engine/test_heldDeciderErrorNesting.ts`: a name inside another call in the decider or an answer, beside the
  choice, and alone, bound to a literal and to a draw, nested in `ABS` and `INT`: the wrapper's handler runs as often
  as with the value written in place, which is once a level.
- `tests/engine/test_heldDeciderShape.ts`: the same placements under shape readers answer and draw as the binding's text
  written in place, for one-value and table-capable bindings; a second name bound to `COUNTIF(A1:A3,d)` or `NOT(s)`
  decides a choice as its value written in place; a draw after a held name inside a call beside a table, or after a held written error,
  draws as written in place.
- `test_heldDeciderErrorNesting.ts` also asks once about a call beside a range and a held value nested in choices.

- `tests/engine/test_catcherValueRangeEnd.ts`: a draw beside an elementwise call of a name (`RAND()/SQRT(d)`) in a
  catcher beside `:` was pinned as main held it back; it now draws as with the value written in place, beside the bare
  name's case.

The first two fail on main.
