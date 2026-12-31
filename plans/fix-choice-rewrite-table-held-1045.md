# fix: a decision of one drawn value is not held ahead of a draw written before it (#1045, part of #718)

## Problem

With A1 = 1, A2 blank, A3 = 3 (issue #1045):

- `=SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE(A1:A3,1),6),IF(RAND(),A1,A3))` answered 3 where its LET form answers 8.
- `=SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),INDEX(A1,1),Missing!A1))` reports `Invalid reference: Missing!A1` where its
  LET form does not.

The issue attributes both to #993's hand-off of a kept table across the rewrite of its choice.

## Findings

Neither comes from the hand-off.

- Case 1 reproduces with no rewrite at all: `=SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6),IF(RAND(),A1,A3))` answers 3
  where LET answers 8. The hold of decisions (heldDecisions.ts `decisionSpans`) holds `IF(RAND(),A1,A3)`, so its
  decider is drawn ahead of the formula, before the choice written first, whose decider answers a table and is not
  held. LET binds them in the order written. This is #718 (a held decision drawn before an earlier draw other than a
  direct `RAND`, `RANDBETWEEN` or `RANDARRAY`). The hand-off makes the rewritten choice read as the literal-sibling
  one, which is right; refusing it there (the route #1044 took for one-cell values) only drew again and matched LET by
  chance.
- Case 2 reproduces with no draw: `=SUM(IF({FALSE;TRUE},INDEX(A1,1),Missing!A1))` reports the diagnostic and its LET
  form does not. Before #993 the drawing formula reported it too whenever its second draw took the missing branch. The
  hand-off does not change it; refusing it would only lose the LET answer.

## Change

- heldDecisions.ts `decisionSpans` is unchanged. A new `spansInWrittenOrder` returns no span where a draw none of the
  spans holds is written before the first and decisionDrawnInPlace.ts permits the formula; otherwise every span.
- decisionsHeld.ts applies it only where the formula is the whole cell formula (cellFormulaTexts.ts): a fragment the
  evaluator reads on its own (inside `IF(TRUE, ...)` or a `LET` binding) sits among draws it cannot see.
- decisionDrawnInPlace.ts (new, pure) permits only #1045's shapes: one `SUM` call whose last argument is the one
  decision `IF(RAND(), a, b)` (the draw perhaps compared with a number, answers grid cells or numbers); every other
  argument a grid cell, a number, `RAND()`, `-RAND()`, `SEQUENCE(int, int, RAND())` of more than one cell, or `IF`
  deciding by such a table compared with a number (perhaps sorted) between cells, numbers or `TAKE(cell:cell, count)`.
- Why this narrow: two Codex rounds found ways past wider rules (other readers drawing twice, `COUNTA`'s error path,
  computed references losing blanks, one-cell tables, erroring starts, logical siblings coerced otherwise when bound,
  invalid arities, re-entry). The owner's rule is to keep the fix to the issue's own shapes.
- The hand-off (operandAlone.ts) is unchanged. Case 2 is unchanged and documented.

## Left as on main

- Every formula outside these shapes, and every fragment: decisions still held ahead of earlier draws (#718).
- A one-cell operand beside another draw stays refused by #1044's `drawsOnlyIn`, so it is still drawn again.
- A formula naming a missing sheet answering `#REF!` with the sheet reported, where its LET form may not (#847, #870).

## Tests

- `test_heldDecisionDrawOrder.ts`: unchanged; its pins of main's holds still pass.
- `test_choiceRewriteHandsOnce.ts`: the issue's rows (and the literal-sibling form) answer and draw as LET.
- `test_decisionDrawnInPlace.ts`: each permitted shape and its near misses; the shapes answer as written-order LET; a
  fragment and shapes outside the rule draw the decision first, as main.
- Differential against origin/main over generated formulas beside their LET forms (draws before decisions × decisions
  × readers, and the hand-off grid with extra arguments), under two draw scripts.
