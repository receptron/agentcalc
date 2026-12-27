# fix: AGGREGATE calculates a value-only MAP or BYROW once, as LET binding it (part of #598)

## Problem

`=AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())))` drew its callback twice per element, and answered from the
second draws, where `=LET(m,MAP({1;2},LAMBDA(v,RAND())),AGGREGATE(9,4,A1:A2,m))` draws once per element. BYROW the
same. `aggregateDrawnValues.ts` `drawnPlan` binds a drawing argument ahead of the call only when it draws only as
written; a helper handing a LAMBDA (`mayHandCallback`) never does, so AGGREGATE read it in place, probing it first.

## Fix (Codex's PR 2 for #598 in the remainder triage)

`src/engine/valueOnlyHelper.ts` (pure) permits, and nothing else:

- MAP (one or more inputs) or BYROW (one input), whole;
- each input an array constant as written (`isWrittenArrayConstant`: `{1;2}+{3,4}` and `{1;2,A1}` refuse);
- a LAMBDA last, one required parameter per input, within LAMBDA's parameter bound;
- its body, each parameter read as a number, drawing and reading nothing else (`drawsOnlyNumbers`: RAND() and
  RANDBETWEEN of plain numbers and plain numbers joined by binary operators); a parameter is matched as a whole name
  token in Excel's case folding, as LAMBDA binds it (`ß` binds `SS`); a parameter called as a function refuses.

`drawnPlan` admits such a helper as a value place (its callback is handed only to it), so it is calculated once
through `shapedValueOf`, its invocations drawing in order. `mayHandCallback` stays as it is for every other text.

The helper is admitted only as the call's sole callback: no other argument, the function number and options included,
may hand one (`mayHandCallback`), and no answer is a callable choice (`callableChoiceOf`). Every other argument still passes `drawnPlan`'s checks, so a second helper,
another callback, or a sibling they refuse (`LET(x,1,x)`, `SUM(A1:A2)+RAND()`) leaves the whole call as on main. A
decision held for the formula (heldDecisions.ts) is drawn first, as an outer LET binding it, then the helper.

Left out: the array form (functions 14 to 19) does not go through `drawnPlan`; it and the refused siblings above are
read as on main and pinned. Parameters standing beside a number or name (`2v`, `2.v`) refuse, as a number in their
place would merge with it.

## Checked

- Tests: inline against LET-bound in answer and draws; element draw order; a helper read in place keeps its answer;
  the predicate in both directions.
- Mutation: dropping the helper from `drawnPlan` turns tests red.
- Generated differential against main over MAP/BYROW with constant and range inputs, bodies within and outside the
  grammar, AGGREGATE functions 1–19 with options and a trailing draw: every changed row equals its LET-bound form in
  answer and draw count (rows reading NOW() excluded, which differ only by the clock between runs). It checks changed
  rows only, so it does not establish parity for the forms left out above.
- The predicate before and after review over generated helpers (ASCII parameter names, bodies in and out of the
  grammar, constant and other inputs): they differ only on inputs `isWrittenArrayConstant` refuses.
