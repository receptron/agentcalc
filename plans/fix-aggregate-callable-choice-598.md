# fix: AGGREGATE decides a drawn choice of a callable in written order (part of #598)

## Finding

`AGGREGATE`'s reference form binds its drawing arguments ahead of the call, in written order, as `LET` would
(`drawnPlaces`), but only where every drawing argument can answer only a value. A drawn `IF`/`CHOOSE` handing a `LAMBDA`
fails that (`mayHandCallback`), so the whole call read as before: the later `RAND()` drew first and the choice's
decider after it. Bound by `LET`, the decider draws in its turn (#755, `drawnChoiceBinding`).

## Fix (design from the Codex triage consult on #598)

- `aggregateDrawnValues.ts` `drawnPlan` (was `drawnPlaces`): a place is a value place, as before, or a decision place:
  an `IF`/`CHOOSE` that `drawnChoiceParts` accepts (bare, its decider drawing numbers only), written with a count it
  takes, whose answers are each a plain literal or a whole `LAMBDA`, at least one a `LAMBDA`, where decisions may be held
  (`mayHoldDecisions`). Every other argument keeps the existing checks; any failing one leaves the whole call as before.
- `aggregate.ts`: under `withHoldingScope`, in written order, a value place holds its value and a decision place holds
  its decider's value and is rewritten as the choice with it held; the call then reads the rewritten arguments as before.
- `drawnChoiceDecider.ts`: `isPlainLiteral` and the `DrawnChoice` type, shared.

## Left open on #598

A bracketed decider (`CHOOSE(1+(RAND()>0.5),…)`, past the shared grammar, LET reads it out of order too); a completed
MAP/BYROW whose callback is value-only; a drawing `INDEX` of a reference as the fourth argument; a chart beside a draw;
calculated text passed directly (owner's call).

## Checked

- Old and new over generated `AGGREGATE(f,o,a,b)` (functions 9, 4, 14; options 4, 6; pairs of drawing, reference,
  callable-choice, malformed and bracketed arguments), scripted draws: every changed answer or draw count now equals the
  same arguments bound by `LET` in written order.
