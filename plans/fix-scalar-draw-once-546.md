# fix: an expression over arrays calculates a scalar draw once (#546)

## Problem

`{1;2;3}*RAND()` multiplied each element by a draw of its own: an expression over arrays is evaluated element by
element with each array operand replaced by its element, and a call that answers one value was no operand, so it
was written into every element's formula and drawn again there. Excel calculates a scalar operand once and spreads
it; per-element numbers are what RANDARRAY is for. The same formula with the draw bound by LET already answered so.

## Change

`operandsSpreadingDraws` (drawnOperands.ts) scans the expression's operands again with every call that draws anew by
its text (RAND, RANDBETWEEN, NOW or TODAY called or handed to a helper by name), calls or hands over only built-in
functions, and cannot answer a reference counted as one, marked `spreadDraw`. A call is marked only while no call left in the formula's
text stands before it, so nothing is calculated ahead of a call written earlier: its draw, its error and its chart
keep their turn. The evaluator hands that list to `evaluateOverArrays` only once the plain scan has found an array
operand, so a formula with none is untouched. A marked call is calculated once and spread over the elements. A
failing draw stops the draws after it, as a failing call stops the formula's own reading, and every element answers
its error. A call is marked by its text alone, so one whose draw no element would reach (`SUM(IF(FALSE,RAND(),1))`)
is still calculated once ahead.

## Scope

A call that may answer a reference (IF, CHOOSE, INDEX, …) and a workbook function are left per element, since a
chosen blank cell must stay blank; a call after one of them is left per element too. A call that draws only through a
seed left out (SAMPLE, LHS, RANDOM.DRAW, …) is not told from its text, as nowhere else in the engine that reads draws
ahead (`evaluatesAlike`), so it stays per element. A function lifted over an array argument (`ROUND({1.1;2.2},RAND()*3)`, `IF({TRUE;TRUE},RAND())`) still evaluates
each element's call whole, drawing per element: a choosing function evaluates only the branch an element takes, so
spreading there needs its own rule (#575).

## Tests

tests/engine/test_spreadDraw.ts: the issue's formulas answer as the LET form, a later draw included; the elements
share one draw; a failing draw is each element's error; the operand scan in both directions.
