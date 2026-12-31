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

- heldDecisions.ts `decisionSpans`: the spans found as before (`spansHeld`) are kept up to the first one written after
  a draw none of them holds, where that one and every later one may be drawn once in its place; then those are not
  held and are drawn in their place, as LET binds them. Where any of them may not, all are held as before.
- decisionDrawnInPlace.ts (new, pure) says what may be drawn in place, as PERMITTED forms:
  - `drawsScalarOnly`: the decider is only `RAND` and `RANDBETWEEN` calls, cells, numbers, arithmetic and comparison
    operators, brackets and commas. A decider that may answer a table makes a choice taken element by element, which
    may be decided again when unheld.
  - `standsInReaderOnce`: the formula is one call of `SUM`, `COUNT`, `COUNTA`, `MAX`, `MIN`, `AVERAGE` or `PRODUCT`,
    and the decision is exactly one of its arguments. Other readers (`AGGREGATE`, a catcher, `LET`, an operator
    around the decision) may calculate it again: an earlier version without this bound drew such decisions twice in
    the suites for value-only helpers, one-value folds, invalid-parameter LAMBDAs and drawn range errors.
  - `othersReadOnce`: every other argument of that call is written with `RAND`, `RANDBETWEEN`, `SEQUENCE` and `SORT`
    calls, cells, logicals, numbers and operators (no union), or is a choice deciding by such an argument between
    answers written with cells, logicals, numbers and operators; `TAKE`, `INDEX` and `OFFSET` answers only where the
    decider is a `SEQUENCE` of literal size above one. A one-cell table a choice hands on is refused beside another
    draw (#1044) and read again, as is a drawing answer; moving a decision past such an argument changed main's
    answer in the hand-off grid, so those keep main's holds.
- The hand-off (operandAlone.ts) is unchanged. Case 2 is unchanged and documented.

## Left as on main

- A decision after a draw it does not hold, where any decision from there on may decide by a table, is not a whole
  argument of one of those readers written as the formula, or stands beside an argument that may be read again:
  still held ahead, as #718 describes.
- A one-cell operand beside another draw stays refused by #1044's `drawsOnlyIn`, so it is still drawn again.
- A formula naming a missing sheet answering `#REF!` with the sheet reported, where its LET form may not (#847, #870).

## Tests

- `test_heldDecisionDrawOrder.ts`: the decisions the old list pinned as held after an unheld draw now go unheld and
  answer as LET in the order written (ten rows checked against LET), a prefix before the first unheld draw stays held,
  and a table decider keeps every hold.
- `test_choiceRewriteHandsOnce.ts`: the issue's rows (and the literal-sibling form) answer and draw as LET.
- `test_decisionDrawnInPlace.ts`: `drawsScalarOnly`, `standsInReaderOnce` and `othersReadOnce` both ways.
- Differential against origin/main over generated formulas beside their LET forms (draws before decisions × decisions
  × readers, and the hand-off grid with extra arguments), under two draw scripts.
