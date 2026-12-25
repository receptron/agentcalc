# fix: a draw among a lifted function's arguments is drawn once (part of #575)

## Problem

A function given an array where it takes one value answers element by element (`ROUND({1.11111;2.22222},RAND()*5)`).
Each element was calculated from the call's text with the array element written in, so a scalar draw among the other
arguments was drawn again for every element. The same draw bound by LET is drawn once and used for every element.

## Change

`liftedSpreadingDraws` (drawnOperands.ts) finds that draw by the same rule `operandsSpreadingDraws` applies to an
expression over arrays (#546): exactly one drawing call among the arguments read as one value, and no other call
there, so no draw, error or chart changes its turn relative to another call. It adds the whole argument holding the
draw (`RAND()*5`) to the operands the call is lifted over, marked `spreadDraw`. The evaluator then reads it once, in
written order with the tables (#683), and writes its value into every element.

The argument is added only where the call's own reading keeps its value (`keepsDrawnArgument`, computedRangeReads.ts:
the static half of `operandKeeper`). A lift can fall back to that reading after drawing, for a one-cell table or a
table that fails; the kept value then stands for the argument, so the draw is not taken again. So the draw is not
spread where its argument also holds a table (`ABS({1;2;3}+RAND())`), where its text is written again in the call,
inside a literal included (`CONCATENATE({"RAND()"},RAND())`), or where another argument may hand a callback. A call
given too few or too many arguments is refused before any is read, so it is not spread either.

Where every element already stops at an error written before the draw's argument (`ROUND({#N/A;#N/A},RAND())`, or a
range whose cells all hold errors), the call takes no draw, as on main: an element that stops at an earlier argument
reads nothing after it, so the draw is left in each element's formula as written (`calledOperandTable`,
arrayEvaluation.ts). Where only some elements stop, it is drawn once for the others. A table resolved before the call is lifted (OFFSET, INDEX
or an IF decided ahead) is read before a draw written to its left, for expressions and lifted calls alike; that is #731.

Only a function answering element by element throughout (`elementwiseFunctions.ts`) is read this way. A choosing
function (IF, CHOOSE, IFS, SWITCH and the catchers) reads a branch only for the elements that take it, so drawing
there once needs a rule of its own; `IF({TRUE;TRUE},RAND())` is left open in #575.

## Verification

- `tests/engine/test_liftedSpreadDraw.ts`: lifted calls over a constant, a range, a drawn table and a failing draw
  answer as the same draws bound by LET, the next draw in the cell included; a lift that falls back to the call's own
  reading (a one-cell table, an empty one), a draw written twice and a call given too many arguments draw as on main;
  a table or range whose elements all hold errors before the draw takes none, one holding some draws once; the operand marking is pinned in both directions (a
  choosing function, another call, two draws, no lift).
- Old-vs-new run over generated lifted calls (element-by-element functions and choosing ones, tables that draw or do
  not, scalar arguments that draw once, twice, beside another call or not at all): every formula that changed has
  one drawing call among an element-by-element function's arguments, in an argument holding no table, and no other
  call there; sampled changes answer
  as the LET binding the draws in written order.
