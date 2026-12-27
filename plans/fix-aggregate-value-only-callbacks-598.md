# fix: AGGREGATE calculates a value-only MAP or BYROW once, as LET binding it (part of #598)

## Problem

`=AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())))` drew its callback twice per element, and answered from the
second draws, where `=LET(m,MAP({1;2},LAMBDA(v,RAND())),AGGREGATE(9,4,A1:A2,m))` draws once per element. BYROW the
same. `aggregateDrawnValues.ts` `drawnPlan` binds a drawing argument ahead of the call only when it draws only as
written; a helper handing a LAMBDA (`mayHandCallback`) never does, so AGGREGATE read it in place, probing it first.

## Fix (Codex's PR 2 for #598 in the remainder triage)

`src/engine/valueOnlyHelper.ts` (pure) permits, and nothing else:

- MAP (one or more inputs) or BYROW (one input), whole;
- each input an array constant;
- a LAMBDA last, one required parameter per input;
- its body, each parameter read as a number, drawing and reading nothing else (`drawsOnlyNumbers`: RAND() and
  RANDBETWEEN of plain numbers and plain numbers joined by binary operators); a parameter called as a function refuses.

`drawnPlan` admits such a helper as a value place (its callback is handed only to it), so it is calculated once
through `shapedValueOf`, its invocations drawing in order. `mayHandCallback` stays as it is for every other text.

## Checked

- Tests: inline against LET-bound in answer and draws; element draw order; a helper read in place keeps its answer;
  the predicate in both directions.
- Mutation: dropping the helper from `drawnPlan` turns tests red.
- Generated differential against main over MAP/BYROW with constant and range inputs, bodies within and outside the
  grammar, AGGREGATE functions 1–19 with options and a trailing draw: every changed row equals its LET-bound form in
  answer and draw count (rows reading NOW() excluded, which differ only by the clock between runs).
