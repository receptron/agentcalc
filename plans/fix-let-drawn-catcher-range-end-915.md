# Fix: a LET name bound to a drawing catcher falling back to a reference answers that reference (#915)

## Problem

With A2:A3 blank, `LET(d,IFERROR(RANDBETWEEN(2,1),A2),SUM(d:A3))` answered `#VALUE!`. The catcher written in place
(`SUM(IFERROR(RANDBETWEEN(2,1),A2):A3)`), the same catcher with a first argument that draws nothing, and the two-step
form `LET(h,RANDBETWEEN(2,1),d,IFERROR(h,A2),SUM(d:A3))` all answer 0, the range A2:A3, from one draw (none for the
first argument that draws nothing).

`bindingFor` (let-lambda.ts) asks `alikeReferenceOf` for the reference a binding names, and that refuses any text that
may answer anew, so the catcher fell through to its value (the blank fallback read as a value), and a value is no range
end. The two-step form binds the draw first as a held value; the catcher over that held value draws nothing, so its
fallback is followed to the reference. `drawnChoiceBinding` already binds IF and CHOOSE so (#755); catchers had no such
path.

## Fix

`bindingFor` first tries `drawnCatcherBinding`. What is PERMITTED (`drawnCatcherParts` in `drawnCatcher.ts`, plus
`mayHoldDecisions`):

- decisions may be held in the cell (no missing-sheet veto);
- the text LET binds is IFERROR or IFNA written bare (no bracket around the call) and against its bracket, with exactly
  two arguments;
- its first argument may answer anew (`evaluatesAlike` refuses it) and binds as one thing: no LAMBDA, choice among
  functions or union, which a binding keeps as written;
- its fallback is a reference written on the grid (`isWrittenReference`: a cell or range, a sheet allowed).

There the first argument is bound in the binding's turn exactly as a name bound just before it would be (the full
`bindingFor` path, so a catcher written as the first argument is bound so in turn), written in the first argument's
place as `substituteName` writes a bound name, the fallback kept as written (a name not yet bound leaves it so, and a
fallback such as `D$2` must not have its column read as the name `d`), and that text is bound without the catcher step.
The name so answers as `LET(h,first,x,CATCHER(h,fallback),…)`, with the same draws in the same order. Any other text
binds as on main.

## Left out

- A fallback that is not a reference written (a value, `INDEX(…)`, a union, a spill reference), a bracketed or spaced
  catcher, three arguments, a catcher inside an expression: as main.
- A LAMBDA called with such a catcher (`LAMBDA(d,SUM(d:A3))(IFERROR(RANDBETWEEN(2,1),A2))`) is still `#VALUE!`, on main
  and here: LAMBDA arguments are not bound through `bindingFor`.
- The target is the two-step form, not Excel: where the two-step form itself answers a value for a first argument that
  names a reference through a draw (`INDEX(A1:A3,RANDBETWEEN(1,3))`), so does this.

## Tests

`tests/engine/test_letDrawnCatcherBinding.ts`: the issue's formula; a seeded generated check that the one-step binding
answers and draws as the two-step form over catchers, drawing first arguments (a nested catcher among them), fallbacks (mixed references among them), names
and calculations
(`LET_DRAWN_CATCHER_SEED` reruns one); shapes outside the rule, and a formula whose decisions are not held, pinned to main's answers; `drawnCatcherParts` in both
directions. A scratch run over the full cross product of those lists found no difference from the two-step form, where
main differed in many; a second scratch run over shapes outside the rule found main and this branch alike, except a
fallback written as a range chain, which the evaluator bounds to a range before LET binds it.
