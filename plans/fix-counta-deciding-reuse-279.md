# COUNTA reads a choice's decided table once (part of #279)

## Problem

`=COUNTA(IF(RANDARRAY(1,A2)<0.2,1,2))`: `countaOf` (`functions/statistical.ts`) decides the choice ahead through
`writtenInPlace`, then calculates the choice element by element through `evaluateValue`, which calculates
`RANDARRAY(1,A2)` again. #593 hands the decision's tables on, but only inside a reader scope opened on the choice, and
COUNTA opened none around its own reading.

## Change

What is PERMITTED, all else refused, as in #593: a value passes from a decision to the calculation of the same choice
occurrence, for the same operand occurrence, in the same cell.

- `countaHandler` reads an argument that `handsDecidingOperands` accepts through `choiceCountaOf`, which opens a reader
  scope (`readAheadValues.ts`) on that argument around `countaOf`. Every other argument is read on main's path.
- `SUBTOTAL(3,…)` and `SUBTOTAL(103,…)` count through `countaHandler`, so they take the same scope.
- `choiceArgumentValues` is left as it is, rather than generalised to take a callback: a closure there adds a frame on
  every aggregate's choice path.

## Left out

- COUNTBLANK, ROW / COLUMN and TRIMRANGE: the next pieces on #279.
- A choice written inside another choice's branch (`COUNTA(IF(TRUE,IF(D,1,2),0))`), a choice whose branch is rewritten
  before it is calculated (`COUNTA(IF(D,INDEX(A1:A2,1),2))`) and a one-cell deciding table still draw as on main: the
  later pieces on #279 (occurrence identity, the one-cell decision).

## Verification

- `tests/engine/test_decidingOperandsReadOnce.ts`: COUNTA counts the table from one draw beside other arguments; two
  arguments written alike draw once each; COUNTA, SUBTOTAL(3,…) and SUBTOTAL(103,…) are among the matrix readers. Without the scope these fail.
- Old and new answers compared over generated nonvolatile choosing calls under COUNTA, and over choices whose deciding
  operand reads another cell: no difference.
- Chains of COUNTA cells, plain and through the handoff, against main with and without `--jitless`.
