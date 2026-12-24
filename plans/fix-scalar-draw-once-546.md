# fix: an expression over arrays calculates a scalar draw once (#546)

## Problem

`{1;2;3}*RAND()` multiplied each element by a draw of its own: an expression over arrays is evaluated element by
element with each array operand replaced by its element, and a call that answers one value was no operand, so it
was written into every element's formula and drawn again there. Excel calculates a scalar operand once and spreads
it; per-element numbers are what RANDARRAY is for. The same formula with the draw bound by LET already answered so.

## Change

`operandsSpreadingDraws` (drawnOperands.ts, pure) scans the expression's operands again with a call that draws anew
(RAND, RANDBETWEEN, NOW, TODAY anywhere inside it) counted as one, marked `spreadDraw`. The evaluator hands that
list to `evaluateOverArrays` once the plain scan has found an array operand, so a formula with none is untouched.
The marked operand is calculated once; a failing draw is its error value, which every element answers as before.

## Scope

A function lifted over an array argument (`ROUND({1.1;2.2},RAND()*3)`, `IF({TRUE;TRUE},RAND())`) still evaluates
each element's call whole, drawing per element: a choosing function evaluates only the branch an element takes, so
spreading there needs its own rule. Left to a follow-up issue.

## Tests

tests/engine/test_spreadDraw.ts: the issue's formulas answer as the LET form, a later draw included; the elements
share one draw; a failing draw is each element's error; the operand scan in both directions.
