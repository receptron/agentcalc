# fix: hold the direct draws written before a drawn decision with it (#685)

## Problem

Since #604, a choice that may pick a reference and draws in its condition is held: its decider is evaluated ahead of
the formula (`heldDecisions.ts`, `withDecisionsHeld`, reached from `decisionsHeld.ts`). A draw written before the
choice (`SUM(RAND(),IF(RANDBETWEEN(1,100)>50,A1,B1))`, `RAND()+IF(…)`) is then taken after the decider, out of the
order written; the `LET` form binding the draws in written order answers otherwise.

## Change

`decisionSpans` also returns the direct draws (`RAND`, `RANDBETWEEN`, `RANDARRAY` holding no decision) read before the
last held decision, found where `spansIn` looks for decisions: outside every call, and in the arguments a built-in
reads before it answers, LAMBDA and LET aside. `withDecisionsHeld` holds each such draw's value as LET binds it, in
the order written with the deciders, so both are drawn once, in that order.

Where any other draw may come before a decision (an unseeded sampler, a draw handed by name, a LAMBDA or LET, an
argument read only when needed, the clock, an unknown call, a drawing call enclosing the decision), the decisions are
held alone, as on main.

Dropping the hold instead (this PR's first form) took the decision back to before #604: a decider drawn per element
of an array, a blank pick read as 0.

## Tests

- `tests/engine/test_heldDecisionDrawOrder.ts` (new): the issue's rows and their siblings (operand, an array decider,
  INDEX around the choice, broadcast over an array, ISBLANK) against `LET` in written order, answer from the engine's
  stream and draw count; each differs on main. Held alone where it comes first or only alike calls precede it;
  `decisionSpans` over the rule's cases.
- `tests/engine/test_drawnDecisionHeld.ts`: rows with a `RAND()` written before the decision compared with `LET`
  binding the decision first, which is #685's order; they now compare with `LET` binding the draws in written order.

## Left as is

The draws other than direct ones before a decision: #718.
