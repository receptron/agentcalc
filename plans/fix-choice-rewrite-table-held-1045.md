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

- heldDecisions.ts `decisionSpans`: the spans found as before (`spansHeld`) are kept up to the first written after a
  draw none of them holds, where that one and every later one decides by a draw of one value alone; then those are
  not held and are drawn once in their place, as LET binds them. Where any of them may decide by a table, all are held
  as before, since such a choice left unheld is taken element by element and may be decided again.
- scalarDraw.ts (new, pure) `drawsScalarOnly`: PERMITTED deciders are only `RAND` and `RANDBETWEEN` calls, cells,
  numbers, arithmetic and comparison operators, brackets and commas. Anything else keeps main's hold.
- The hand-off (operandAlone.ts) is unchanged. Case 2 is unchanged and documented.

## Left as on main

- A decision after a draw it does not hold, where any decision from there on may decide by a table: still held ahead,
  as #718 describes.
- A one-cell operand beside another draw stays refused by #1044's `drawsOnlyIn`, so it is still drawn again.
- The missing-sheet diagnostic of an element-by-element choice its LET form lacks.

## Tests

- `test_heldDecisionDrawOrder.ts`: the decisions the old list pinned as held after an unheld draw now go unheld and
  answer as LET in the order written (ten rows checked against LET), a prefix before the first unheld draw stays held,
  and a table decider keeps every hold.
- `test_choiceRewriteHandsOnce.ts`: the issue's rows (and the literal-sibling form) answer and draw as LET.
- `test_scalarDraw.ts`: `drawsScalarOnly` both ways.
- Differential against origin/main over generated formulas beside their LET forms (draws before decisions × decisions
  × readers, and the hand-off grid with extra arguments), under two draw scripts.
