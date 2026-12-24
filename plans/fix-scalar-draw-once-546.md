# fix: an expression over arrays calculates a scalar draw once (#546)

## Problem

`{1;2;3}*RAND()` multiplied each element by a draw of its own: an expression over arrays is evaluated element by
element with each array operand replaced by its element, and a call that answers one value was no operand, so it
was written into every element's formula and drawn again there. Excel calculates a scalar operand once and spreads
it; per-element numbers are what RANDARRAY is for. The same formula with the draw bound by LET already answered so.

## Change

`operandsSpreadingDraws` (drawnOperands.ts, pure) scans the expression's operands again with every built-in call that
cannot answer a reference counted as one, marked `spreadDraw`. A call is marked only while no call left in the
formula's text stands before it, so no draw is taken ahead of one written earlier. `evaluateOverArrays` calculates a
marked call once and spreads it only when that calculation drew from the cell's stream (`randomCallsMade`): RAND,
RANDBETWEEN, a draw handed to a helper by name, a seed left out of SAMPLE or LHS. One that drew nothing answers alike
in every element and is left in each element's formula, as before. The evaluator does this only after the plain scan
has found an array operand, so a formula with none is untouched. A failing draw becomes its error value, and every
element answers that error, as before.

## Scope

A call that may answer a reference (IF, CHOOSE, INDEX, …) and a workbook function are left per element, since a
chosen blank cell must stay blank; a call after one of them is left per element too. A function lifted over an array argument (`ROUND({1.1;2.2},RAND()*3)`, `IF({TRUE;TRUE},RAND())`) still evaluates
each element's call whole, drawing per element: a choosing function evaluates only the branch an element takes, so
spreading there needs its own rule (#575).

## Tests

tests/engine/test_spreadDraw.ts: the issue's formulas answer as the LET form, a later draw included; the elements
share one draw; a failing draw is each element's error; the operand scan in both directions.
