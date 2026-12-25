# A one-cell table a decision calculated is handed on (part of #279)

## Problem

`=SUM(IF(RANDARRAY(1,1)<0.2,1,2))` drew three times:

1. the choice's decision (`chosenReading`, through `handingChosenOf`);
2. the call taken element by element (`evaluateCallOverArrays`), because `noteDirectOperands` and `notingAttempt` kept
   only tables of more than one cell;
3. the scalar fallback the one-cell call then takes, which calculates its operands again (#228's, a call inside a
   larger argument).

The decision's own extra draw, the second, is #279's. The third is #228's.

## Change

- `decidingOperands.ts`: a call operand, or a whole deciding argument, answering a one-cell table is noted too when the
  call is written with number and logical literals only, or arguments left out (`literalArgumentsCall.ts`). Such a
  call is lifted over nothing, so it
  answers alike whether a one-cell table's shape is kept (the decision) or not (the taker's scalar read). A call with a
  reference, array or call in an argument can differ: kept shape lifts `SEQUENCE({2})` to one cell, a scalar read
  answers two rows. That rule is written as what is permitted: text arguments are refused too, which costs a one-cell
  `TEXTSPLIT` a second calculation but never an answer, so no quoting form can slip through.
- `arrayEvaluation.ts`: an operand's value is noted as its call answered it, a one-cell array as that table
  (`OperandTable.value` holds it collapsed to its one value, `isArray` says it was a table), so the call taken element
  by element reads the handed value with the shape it would have calculated.

A one-cell error a call answers is collapsed to one value (`oneCellTables.ts`), is no array, and is not noted.

## Left out

- The scalar fallback's draw (#228).
- A one-cell call whose decision one value settles: nothing is kept, as before.
- A one-cell call with a reference, array or call in an argument (`RANDARRAY(1,A2)` with A2 holding 1): calculated
  again, as before.

## Verification

- `tests/engine/test_decidingOperandsReadOnce.ts`: SUM, MAX, COUNTA, AND and ROWS over IF, and SUM over IFS, SWITCH,
  IFERROR and CHOOSE draw twice where they drew three times; a deciding argument that is one call answering a one-cell
  table draws once. Non-volatile one-cell calls answer as their written constants under each chooser and reader listed.
- Old and new compared over generated non-volatile formulas (one-cell and two-cell deciding calls under operators and
  calls, every chooser, the reference, aggregate, counting and logical readers): no grid differs. A mutation handing a wrong one-cell value changes answers in
  the same run, so the comparison reaches the handoff.
