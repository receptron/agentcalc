# fix: a draw among a lifted function's arguments is drawn once (part of #575)

## Problem

A function given an array where it takes one value answers element by element (`ROUND({1.11111;2.22222},RAND()*5)`).
Each element was calculated from the call's text with the array element written in, so a scalar draw among the other
arguments was drawn again for every element. The same draw bound by LET is drawn once and used for every element.

## Change

`liftedSpreadingDraws` (drawnOperands.ts) adds that draw to the operands the call is lifted over, marked `spreadDraw`,
by the same rule `operandsSpreadingDraws` applies to an expression over arrays (#546): exactly one drawing call among
the arguments read as one value, and no other call there, so no draw, error or chart changes its turn relative to
another call. The evaluator then reads it once, in written order with the tables (#683), and writes its value into
every element.

Only a function answering element by element throughout (`elementwiseFunctions.ts`) is read this way. A choosing
function (IF, CHOOSE, IFS, SWITCH and the catchers) reads a branch only for the elements that take it, so drawing
there once needs a rule of its own; `IF({TRUE;TRUE},RAND())` is left open in #575.

## Verification

- `tests/engine/test_liftedSpreadDraw.ts`: lifted calls over a constant, a range, a drawn table and a failing draw
  answer as the same draws bound by LET, the next draw in the cell included; the operand marking is pinned in both
  directions (a choosing function, another call, two draws, no lift).
- Old-vs-new run over generated lifted calls (element-by-element functions and choosing ones, tables that draw or do
  not, scalar arguments that draw once, twice, beside another call or not at all): every formula that changed has
  one drawing call among an element-by-element function's arguments and no other call there; sampled changes answer
  as the LET binding the draws in written order.
