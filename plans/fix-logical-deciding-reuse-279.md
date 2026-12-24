# AND, OR and XOR read a choice's decided table once (part of #279)

## Problem

`=AND(IF(RANDARRAY(1,A2)<0.2,1,0))`: `argValues` (`functions/logical.ts`) decides the choice ahead through `chosenOf`.
When the deciding argument answers a table, the decision gives up and the call is taken element by element, which
calculates `RANDARRAY(1,A2)` again. #593 hands the decision's tables on to that calculation, but only inside a reader
scope opened on the choice, and AND, OR and XOR opened none: two draws, the answer from the second.

## Change

What is PERMITTED, all else refused, as in #593: a value passes from a decision to the calculation of the same choice
occurrence, for the same operand occurrence, in the same cell.

- `overArgValues` reads an argument that `handsDecidingOperands` accepts (one whole choosing call with a call in a
  deciding place) inside a reader scope (`readAheadValues.ts`) opened on that argument, entered and left in place
  around its `argValues`. Every other argument is read on main's path, with no scope.
- Nothing else changes: the handoff, its key and the choice predicate are #593's.

## Left out

- COUNTA, COUNTBLANK, ROW / COLUMN, TRIMRANGE and SUBTOTAL(3,…), which read their arguments by other paths: the next
  pieces on #279.
- The one-cell deciding table and the other residuals listed on #279.

## Verification

- `tests/engine/test_decidingOperandsReadOnce.ts`: AND, OR and XOR answer from the first table in one draw; two
  arguments written alike draw once each; AND, OR and XOR are among the matrix readers. Without the scope these fail.
- Old and new answers compared over generated nonvolatile choosing calls under AND, OR and XOR (with other arguments,
  `LET`, `MAP`, `NOT` and nested choices), and over choices whose deciding operand reads another cell: no difference.
- Chains of plain AND cells and of OR cells over a scalar choice overflow at the same length with and without this
  change. A chain whose every cell goes through the handoff (`XOR(IF(SEQUENCE(1,2,<previous>)>0,1,0))`) overflows a
  couple of cells sooner, the cost #593 accepted for its scope and handing frames.
