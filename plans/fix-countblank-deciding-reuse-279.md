# COUNTBLANK reads a choice's decided table once (part of #279)

## Problem

`=COUNTBLANK(IF(RANDARRAY(1,A2)<0.2,"",1))`: `countBlankHandler` (`functions/descriptive.ts`) decides the choice ahead
through `writtenInPlace`, then reads the choice as a range, which calculates it element by element and calculates
`RANDARRAY(1,A2)` again. #593 hands the decision's tables on, but only inside a reader scope opened on the choice, and
COUNTBLANK opened none.

## Change

What is PERMITTED, all else refused, as in #593: a value passes from a decision to the calculation of the same choice
occurrence, for the same operand occurrence, in the same cell.

- The reading moves into `blanksIn`. An argument that `handsDecidingOperands` accepts is read through `choiceBlanksIn`,
  which opens a reader scope (`readAheadValues.ts`) on it around `blanksIn`, entered in place as the scope's other
  readers enter it. Every other argument is read as on main.

## Left out

- ROW / COLUMN and TRIMRANGE: the next piece on #279.
- A choice written inside another choice's branch, a choice whose branch is rewritten before it is calculated (a
  reference call such as `INDIRECT`, `OFFSET` or `INDEX` there) and a one-cell deciding table still draw as on main:
  the later pieces on #279.

## Verification

- `tests/engine/test_decidingOperandsReadOnce.ts`: COUNTBLANK counts the empty text the first table chose, from one
  draw; COUNTBLANK, written plain and with spaces in its brackets, is among the matrix readers. Without the scope these
  fail.
- Old and new answers compared over generated nonvolatile choosing calls under COUNTBLANK, and over choices whose
  deciding operand reads another cell: no difference.
- Chains of COUNTBLANK cells through the handoff against main with and without `--jitless`.
