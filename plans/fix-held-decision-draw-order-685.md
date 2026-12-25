# fix: hold the direct draws written before a drawn decision with it (#685)

## Problem

Since #604, a choice that may pick a reference and draws in its condition is held: its decider is evaluated ahead of
the formula (`heldDecisions.ts`, `withDecisionsHeld`, reached from `decisionsHeld.ts`). A draw written before the
choice (`SUM(RAND(),IF(RANDBETWEEN(1,100)>50,A1,B1))`, `RAND()+IF(…)`) is then taken after the decider, out of the
order written; the `LET` form binding the draws in written order answers otherwise.

## Change

`decisionSpans` also returns the direct draw (`RAND`, `RANDBETWEEN`, `RANDARRAY` whose arguments draw nothing) the
formula reads before anything else (`leadingDraw`): written first, signs and brackets aside, or the whole first
argument of SUM, PRODUCT, MAX, MIN, AVERAGE or ABS written there, through such calls. A draw inside an expression in
that argument is not taken, so the aggregate's reading of a scalar stays. It is held only when the formula, that draw and the held decisions written as 0, draws nothing else by
`drawsNothing`, and the formula as written (`mayLead`) names no sampler (a handed or shadowed one escapes
`drawsNothing`; a seeded one is declined too), groups no list in brackets (a union, computed areas too, spread as arguments may take the call
past its count), and reads no value held by an earlier pass. `withDecisionsHeld` holds its
value as LET binds it, ahead of the deciders.

Any other expression keeps main's holding, decisions alone. "Formula" here is each expression passed to
`decisionSpans`: a cell's formula, and each LET binding value on its own (`let-lambda.ts`), so a binding is ordered
within itself.

Dropping the hold instead (this PR's first form) took the decision back to before #604: a decider drawn per element
of an array, a blank pick read as `#VALUE!`. Holding every direct draw read before the last decision (second form) also
held draws a call failing first leaves unread (`LEFT(NA(),RAND())`), and missed draws a residual scan could not see. A draw inside an aggregate's argument
expression (third form) changed how the aggregate reads a scalar (`SUM(RAND()&"x",…)`).

## Tests

- `tests/engine/test_heldDecisionDrawOrder.ts` (new): the issue's rows and their siblings (operand, an array decider,
  INDEX around the choice, ISBLANK, RANDARRAY) against `LET` in written order, answer from the engine's
  stream and draw count; each differs on main. Held alone where it comes first or only alike calls precede it;
  `decisionSpans` over the rule's cases: fail-closed rows, most with a leading `RAND()` it must not hold.
- `tests/engine/test_drawnDecisionHeld.ts`: rows with a `RAND()` written before the decision compared with `LET`
  binding the decision first, which is #685's order; they now compare with `LET` binding the draws in written order.

## Left as is

Draws before a decision other than one leading direct draw: #718.
