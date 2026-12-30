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

The LET handler binds each name through `bindingAfter`, which reads the text as written, before the names bound
earlier are substituted into it. What is PERMITTED (`catcherAfter` in let-lambda.ts over `drawnCatcherParts` in
`drawnCatcher.ts`, plus `mayHoldDecisions`):

- decisions may be held in the cell (no missing-sheet veto);
- the text is IFERROR or IFNA written bare (no bracket around the call) and against its bracket, with exactly two
  arguments;
- its first argument may answer anew (`evaluatesAlike` refuses it) and binds as one thing: no LAMBDA (`writtenLambda`,
  whatever its parameters), choice among functions or union;
- its fallback is a reference written on the grid (`isWrittenReference`: a cell or range, a sheet allowed);
- all of that holds both as written and with the earlier names written into the first argument and the fallback apart;
- no earlier name is spelled as the catcher (`LET(IFERROR,LAMBDA(…),x,IFERROR(…),…)` calls that LAMBDA).

There the first argument is bound as a name of its own would be in the same place (`bindingAfter` on it as written,
so the earlier names go into it alone and a catcher written as the first argument is read so in turn), and written in
its place as `substituteName` writes a bound name, beside the fallback as written; the earlier names are then written
over that whole call, as over `CATCHER(h_,fallback)` once `h_` is written in, and the text is bound by `bindingFor`.
The fallback is never scanned for the first argument's own name, so a fallback such as `D$2` keeps its column under a
name `d`. The name so answers as `LET(h_,first,x,CATCHER(h_,fallback),…)` with a fresh name `h_`, with the same draws
in the same order. Any other text binds as on main: `bindingFor` over the text with the earlier names substituted, as
before.

## Left out

- A fallback that is not a reference written (a value, `INDEX(…)`, a union, a spill reference, a name bound to a
  reference such as `r` in `LET(r,A11,x,IFERROR(RANDBETWEEN(2,1),r),…)`), a first argument that writes a union once
  the earlier names are in it, a bracketed or spaced catcher, three arguments, a catcher inside an expression: as main.
- A LET name spelled as a column is written into a reference with a fixed row on main (`A$1` under a name `a`, #965).
  The one-step form reads through it exactly as the fresh-helper form does, so where that bug decides the answer the two
  agree, and may differ from main; a fallback the bug corrupts is no reference written, so that binding reads as main.
- A LAMBDA called with such a catcher (`LAMBDA(d,SUM(d:A3))(IFERROR(RANDBETWEEN(2,1),A2))`) is still `#VALUE!`, on main
  and here: LAMBDA arguments are not bound through `bindingFor`.
- The equivalence holds for one evaluation of the binding, where the extra binding fits within LET's argument limit. A
  reader that probes the LET for a union before the LET binds (`SUM(LET(x,IFERROR(RAND(),A11),IF(TRUE,x,(A1,B1))))`)
  evaluates the catcher in its probe and draws as on main (#695, the #693 family, as #755 left it); the binding itself
  then answers as the two-step form. Those draw counts are pinned at main's.
- The target is the two-step form, not Excel: where the two-step form itself answers a value for a first argument that
  names a reference through a draw (`INDEX(A1:A3,RANDBETWEEN(1,3))`), so does this.

## Tests

`tests/engine/test_letDrawnCatcherBinding.ts`: the issue's formula; a seeded generated check that the one-step binding
answers and draws as the two-step form with a fresh name `h_` over catchers, drawing first arguments (a nested catcher
among them), fallbacks (mixed references among them), names, names bound earlier (a LAMBDA and a draw) and calculations
(`LET_DRAWN_CATCHER_SEED` reruns one); shapes outside the rule, and a formula whose decisions are not held, pinned to main's answers; `drawnCatcherParts` in both
directions. Scratch runs over the full cross products of those lists, and of names bound earlier with first arguments and fallbacks
using them, found no difference from the two-step form inside the rule, where main differed in many; every difference
left is a shape outside the rule, where this branch answers as main; a second scratch run over shapes outside the rule found main and this branch alike, except a
fallback written as a range chain, which the evaluator bounds to a range before LET binds it.
