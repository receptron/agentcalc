# fix: hold a drawn decision only while nothing before it draws (#685)

## Problem

Since #604, a choice that may pick a reference and draws in its condition is held: its decider is evaluated ahead of
the formula (`heldDecisions.ts`, `withDecisionsHeld`, reached from `decisionsHeld.ts`). A draw written before the
choice (`SUM(RAND(),IF(RANDBETWEEN(1,100)>50,A1,B1))`, `RAND()+IF(…)`) is then taken after the decider, out of the
order written; the `LET` form binding the draws in written order answers as before #604.

## Change

`decisionSpans` keeps a held decision only while the formula text before it, earlier held decisions aside, draws
nothing: built-in calls answering alike (`evaluatesAlike`, seed-aware for samplers), no draw handed by name. From the
first decision a draw (or the clock, or an unknown call) comes before, none is held and the formula is read in turn,
as before #604. `heldInDrawOrder` is the rule, applied to the spans `spansIn` finds, so `LET`'s binding values
(`let-lambda.ts`) follow it too.

## Tests

- `tests/engine/test_heldDecisionDrawOrder.ts` (new): the issue's rows and their siblings (operand, RANDBETWEEN, a draw
  handed by name, an unseeded sampler) against `LET` in written order; held where the choice comes first or only
  alike calls precede it; `decisionSpans` over the rule's cases.
- `tests/engine/test_drawnDecisionHeld.ts`: rows with a `RAND()` written before the decision compared with `LET`
  binding the decision first, which is #685's order; they now compare with `LET` binding the draws in written order.

## Left as is

A choice decided element by element (an array decider) after an earlier draw is not held, so it answers as `LET` does
but draws its decider again, as before #604. Holding it would mean holding the earlier draws too.
