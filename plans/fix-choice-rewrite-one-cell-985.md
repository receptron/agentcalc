# fix: a rewritten choice keeps a one-cell drawing operand its decision calculated (part of #985)

## Problem

#993 made a choice the evaluator rewrites before calculating it element by element (`INDEX(A1,1)` read as `A1`) keep
the operand its decision calculated, but only for a table of more than one cell. With A1 = 1, A2 blank, A3 = 3, the
issue's own formula `=SUM(IFERROR(SORT(RAND()),INDEX(A1,1)))` still drew twice and answered from the later draw, where
`=LET(b,IFERROR(SORT(RAND()),INDEX(A1,1)),SUM(b))` draws once. So did `=SUM(IF(SORT(RAND()),TAKE(A1:A3,1),2))`,
`=SUM(IFERROR(RANDARRAY(1,1),INDEX(A1,1)))` and `=SUM(CHOOSE(SORT(RAND()*2+1),TAKE(A1:A3,1),6))`.

#993 left one-cell values out because review round 2 found two one-cell operands that broke when handed on:

- `=SUM(IF(SEQUENCE(1),RANDARRAY(1)+0,TAKE(A1:A3,1)))`: `SEQUENCE(1)` draws nothing, and its handed value turned away
  the hold liftDrawHold.ts takes of the drawing sibling.
- `=COUNT(IF(TRUE,CHOOSE(RANDARRAY(1)<0.5,A2,A1),0))`: `RANDARRAY(1)` is part of its decider, which the choice's own
  reading reads again when its lift falls back.

## Change

The decision already keeps a one-cell table of a call written with more than literals only where the choice's own
reading takes it as the lift did (decidingOperands.ts, `oneCellReading`): nothing read before it, a whole drawing
argument whose drawn value the reading keeps, beside arguments that each answer alike. Neither round-2 operand passes
that rule.

- `oneCellReading` moves unchanged into its own file, oneCellReading.ts, so operandAlone.ts can use it.
- operandAlone.ts `isHandedAcross` takes the kept operand (place and text). It still requires nothing read before the
  operand, and now PERMITS either tables of more than one cell (as before) or one-cell tables where `oneCellReading`
  holds for that operand in that choice. Both the rename (rewrittenCallKeys.ts) and the hold skip (decisionsHeld.ts
  through `handedOperandsOf`) use it, so they cannot drift apart.
- Review round 1 found two cases the choice alone cannot see: another decision in the cell formula, held and drawn
  before the choice (`=SUM(IF(SORT(RAND()>0.5),TAKE(A1:A3,1),6),IF(RAND(),A1,A3))`), and a sibling naming a missing
  sheet, which the rewritten choice reports where its LET form does not. Round 2 found a draw `evaluatesAlike` cannot
  see (a function handed by name to `REDUCE`). That is the second finding on the rule, so it is stated as what is
  PERMITTED: the cell formula, as written and as evaluated, writes the operand once and past it only calls in a short
  list that neither draw, take a function nor read a name (`CALLS_BESIDE_DRAW`), cells of the same sheet, logicals,
  numbers, text, error literals and operators (operandAlone.ts `drawsOnlyIn`). It refuses some safe formulas (any
  other function, a whole-column reference, a defined name) on purpose. The cell formula's texts are recorded as it
  begins (cellFormulaTexts.ts, beside drawingOffsetBase.ts's depth, adding no frame per cell); outside a cell formula
  the one-cell case is refused.
- Anything else reads as on main.

## Left as on main

- A table its choice reads anything before (`=SUM(IFS(RAND()<0.3,9,SEQUENCE(2,1,RAND()),TAKE(A1:A3,1)))`): what is
  read before may draw again and shift the draws the kept value was decided by. This part of #985 stays open.
- One-cell operands that draw nothing, stand beside a draw, or are part of an argument, and any in a cell formula that
  draws elsewhere or names another sheet. Tables of more than one cell keep #993's behaviour there, which already
  differs from LET for a later held decision (#1045).

## Tests

- `test_choiceRewriteHandsOnce.ts`: the issue's one-cell rows join the LET-equality rows, the generated parity grid
  adds one-cell drawing operands, and the round-2 operands stay pinned at main's draw counts.
- `test_rewrittenChoicePlace.ts`: `isHandedAcross` in both directions for one-cell values.
- Differential against origin/main over generated operands × siblings × choices × readers under two draw scripts, each
  beside its LET form: every formula whose answer or draw count changed must now equal its LET form, and no LET form
  may change.
