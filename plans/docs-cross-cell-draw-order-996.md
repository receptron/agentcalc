# docs: where a drawing cell a formula reads takes its draw (#996)

## Problem

With A3 `=IF(RAND()<0.5,7,8)` and the formula in C1, `=SUM(RAND(),A1:IFERROR(A3,A3))` takes A3's draw before its own
`RAND()`, where `=SUM(RAND(),A1:A3)` takes it after. The formula-level rewrite (choiceRanges.ts) decides the catcher,
and so calculates A3, before the formula is read. Here both forms draw twice and answer one possible outcome.

## Decision

Record that the order between a formula's draws and the draws of the cells it reads is outside the written-form
equivalence, the issue's alternative, rather than reorder the rewrite.

- The catcher must know whether A3 holds an error, so A3 is calculated wherever it is decided. Deciding it at its
  written turn needs a reading of `A1:IFERROR(A3,A3)` during evaluation; none exists (skipping the rewrite answers
  `#VALUE!`), so the only change available would move the answer, not the order.
- The order is already not fixed elsewhere: the same formula written below A3 takes A3's draw first in both forms,
  since cells are calculated in sheet order, and `=SUM(RAND(),IFERROR(A3,A3))` takes it first where
  `=RAND()+IFERROR(A3,A3)` takes it last, with no range at all.
- The catcher form already draws as its `LET` form `=LET(d,IFERROR(A3,A3),SUM(RAND(),A1:d))` and as
  `A1:LET(x,A3,x)`.
- The order moves more than the answer: with A3 `=IF(RAND()<0.5,RAND(),8)`, the catcher form takes three draws where
  the written form takes two, since A3's first draw decides whether it draws again. The record therefore leaves the
  answer and the count to the order too, and the test pins the count only where A3 draws once.
- Excel calculates a cell's precedents before the cell, so there the drawing cell draws first in every form.

## Changes

- `docs/engine.md`: a section on draws in cells a formula reads.
- `tests/engine/test_crossCellDrawOrder.ts`: the issue's formulas, with `IFNA` and `LET` ends and a form with no range,
  draw as many times as their written forms and answer as the written form does in one order or the other: its own
  draw bound first by `LET`, or A3 read first by `LET`.
- `docs/ChangeLog.md`.
