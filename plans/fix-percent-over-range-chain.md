# fix: a % after a range chain divides the whole chain (#266)

## Problem

`=('My Sheet'!$E5):ROWS('My Sheet'!B1:C6)%` answered the text `"(91558.64)(:(6)/100)"`, internal text as a cell's
value. `percentAsDivision` writes each `%` as a division of the operand before it. For an operand ending in `)` it
reads back over the name before the bracket, so a call's name is kept (`ROWS(…)%`); the characters it reads over
include `:`, a reference character, so after a bracketed operand (`(A1):(3)%`) the operand started at the `:` and the
division was written as `(:(3)/100)`. The evaluator could then read neither side as a range.

It shows only when the brackets reach the evaluator: a chain naming a sheet keeps them (rangeOperandBrackets.ts),
which is why the plain `(E5):ROWS(B1:C6)%` already answered `#VALUE!`.

## Scope

- The `%` rewrite only. The spill operator `#` uses the same operand reader but binds tighter than `:` (`A1:B2#` is
  `A1:(B2#)`), so it is left as it is.
- The bracket-dependent answers of #265 (which brackets beside `:` are dropped, which error wins) are separate.

## Fix

`percentChainStart`: while the operand found starts at a `:`, it takes in the operand before that `:` too, since `:`
binds tighter than `%`; a `:` with no operand before it is left as before (the formula stays as malformed as it was).
The walk stops at an operand that does not start at a `:`, such as a quoted sheet name in the middle of a chain; the
engine reads those chains the same either way.

The operand reader scans back only over the operand it reads (the brackets, the run of name characters, the tail an
error value can fill), and the formula's literals are blanked once, so a walk over a long chain reads each character
once rather than rereading everything before each link.

## Tests

`tests/engine/test_percentOperator.ts`:

- rewrites of `%` after chains with bracketed operands, calls and plain references;
- a generated property: over formula text built from reference, bracket, operator and literal pieces, no division is
  opened at a `:` that has an operand before it;
- the issue's formula and its variants answer `#VALUE!`.

Before and after were compared over generated formula text: every rewrite that changed had opened a division at a `:`.
