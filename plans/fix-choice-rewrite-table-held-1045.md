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

- heldDecisions.ts `decisionSpans`: where a draw none of the spans holds is written before the first span, and the
  formula is a form decisionDrawnInPlace.ts permits, no span is held: each decision is drawn once in its place, as
  LET binds it. Any other formula keeps every span as before. A formula holding a decision ahead of the first unheld
  draw keeps them all: an evaluator pass reading the held value scans the formula again with `LET.VALUE` in its place.
- decisionDrawnInPlace.ts (new, pure) is a closed grammar of PERMITTED forms; everything else is refused:
  - the formula is one call of `SUM`, `COUNT`, `COUNTA`, `MAX`, `MIN`, `AVERAGE` or `PRODUCT` (ASCII spelling);
  - each moved decision is a whole argument, written as `IF`, `IFS`, `CHOOSE` or `SWITCH` whose first argument is a
    draw of one value (`drawsScalarOnly`: `RAND` / `RANDBETWEEN` calls, grid cells, numbers, logicals, operators, no
    union) and whose other arguments are plain (grid cells, numbers, logicals, operators);
  - every other argument is plain, a draw of one value, a table draw (`SEQUENCE(rows, columns, start)` with literal
    counts making more than one cell and a start drawing one value at most, or `SORT` of one), or `IF` deciding by a
    table draw compared with a number (perhaps inside `SORT`) between plain values or `TAKE(cell:cell, count)`.
- Each bound came from a measured break: a table decider unheld is decided again; another reader calculates the
  decision again; a choice answering a computed reference loses blanks unheld; a one-cell table a choice hands on, a
  drawing answer, a draw added to a table or a bare range is read again or read otherwise. The rule refuses some safe
  formulas on purpose; the unit tests pin near misses of each permitted form.
- The hand-off (operandAlone.ts) is unchanged. Case 2 is unchanged and documented.

## Left as on main

- Every formula outside the grammar: its decisions are still held ahead of earlier draws, as #718 describes.
- A one-cell operand beside another draw stays refused by #1044's `drawsOnlyIn`, so it is still drawn again.
- A formula naming a missing sheet answering `#REF!` with the sheet reported, where its LET form may not (#847, #870).

## Tests

- `test_heldDecisionDrawOrder.ts`: the decisions the old list pinned as held after an unheld draw now go unheld and
  answer as LET in the order written (ten rows checked against LET), a prefix before the first unheld draw stays held,
  and a table decider keeps every hold.
- `test_choiceRewriteHandsOnce.ts`: the issue's rows (and the literal-sibling form) answer and draw as LET.
- `test_decisionDrawnInPlace.ts`: each permitted form and its near misses.
- Differential against origin/main over generated formulas beside their LET forms (draws before decisions × decisions
  × readers, and the hand-off grid with extra arguments), under two draw scripts.
