# fix: an expression over arrays calculates a scalar draw once (#546)

## Problem

`{1;2;3}*RAND()` multiplied each element by a draw of its own: an expression over arrays is evaluated element by
element with each array operand replaced by its element, and a call that answers one value was no operand, so it
was written into every element's formula and drawn again there. Excel calculates a scalar operand once and spreads
it; per-element numbers are what RANDARRAY is for. The same formula with the draw bound by LET already answered so.

## Change

The rule says what is PERMITTED, after review rounds each found a new way that spreading ahead of another call
changed an order. A call is spread only when it is the one call in the expression read as one value, so no other call
is left whose draw, error or chart could come before or after it. Everything else is evaluated per element as before.

`operandsSpreadingDraws` (drawnOperands.ts) scans the expression's operands again, this time also counting a call
that draws anew by its text: RAND, RANDBETWEEN, RANDARRAY, NOW or TODAY, called, or handed by name as the whole last
argument at a helper's function place (MAP from its second argument on, REDUCE, SCAN and MAKEARRAY third, BYROW and
BYCOL second); a function's name anywhere else is read as a value and refuses the call. Such a call must be written
only in PERMITTED tokens: text, numbers, operators and brackets, a built-in function it calls or hands over, a
logical, a cell, or a sheet's name naming a cell; an array constant holds only literals. No word or sheet may run into
the token before it, a number, text, word, `)`, `}` or `%`, and a space between a name and its `(` or beside `!` (the
evaluator reads no call or reference there) refuses the call. It must hold no LET or LAMBDA and no error literal, and
must be unable to answer a reference. Anything else could hide what the text calls,
so a call containing it keeps its turn. The scan reads the text the evaluator holds, after defined names, LAMBDA calls,
ISOMITTED and references are resolved: what that resolution leaves is all the formula still calls, so a call it
removed is no barrier. This deliberately rejects some calls
that would spread safely, after review rounds each found a new spelling past a list of what to exclude. A call is
marked `spreadDraw` only when it is the sole call outside the table operands, it stands after nothing or an operator
(no sheet's `!`, no completed operand), and the text between operands calls nothing.
The evaluator hands that list to `evaluateOverArrays` only once the plain scan has found an array operand, so a
formula with none is untouched.

The marked call is read after every table operand, as each element would have read it, then calculated once and
spread over the elements. A failing draw is its error in its own place, so the left-error rule and the spill refusal
apply as to any operand. A thrown FormulaError becomes that error value. A call is marked by its text alone, so one
whose draw no element would reach (`SUM(IF(FALSE,RAND(),1))`) is still calculated once ahead.

## Scope

A call that may answer a reference (IF, CHOOSE, INDEX, …) and a workbook function are left per element, since a
chosen blank cell must stay blank. An expression with any other call read as one value (`{1;2}*RAND()+RAND()`,
`ABS(1)+{1;2}*RAND()`) draws per element as before. A call that draws only through a
seed left out (SAMPLE, LHS, RANDOM.DRAW, …) is not told from its text, as nowhere else in the engine that reads draws
ahead (`evaluatesAlike`), so it stays per element. A function lifted over an array argument (`ROUND({1.1;2.2},RAND()*3)`, `IF({TRUE;TRUE},RAND())`) still evaluates
each element's call whole, drawing per element: a choosing function evaluates only the branch an element takes, so
spreading there needs its own rule (#575).

## Tests

tests/engine/test_spreadDraw.ts: the issue's formulas answer as the LET form, a later draw included; the elements
share one draw; a failing draw is each element's error, an earlier element's error kept; a call beside another keeps
its turn; the operand scan in both directions, malformed spellings (spaced names, glued words and sheets, a
function's name read as a value or at a helper's data place, words in an array constant) left unmarked, and each
helper's function place marked.
