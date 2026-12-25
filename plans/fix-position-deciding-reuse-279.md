# ROW and COLUMN read their argument's drawn values once (part of #279)

## Problem

`=ROW(IF(RANDARRAY(1,A2)<0.2,A1:A2,B1:B2))`: `positionHandler` (`functions/lookup.ts`) decides the choice ahead through
`namedReference`, then calculates it as a value, which calculates `RANDARRAY(1,A2)` again. The same happens for an
INDEX over a union whose area argument draws (`ROW(INDEX((A1:A2,A3:A4),{1;2},1,IF(RAND()<0.5,1,2)))`). #572 and #593
hand these values on only inside a reader scope opened on the argument, and ROW and COLUMN opened none. ROWS / COLUMNS
and AREAS already do.

## Change

What is PERMITTED, all else refused, as in #572 and #593: a value passes from a reading ahead to the calculation of the
same occurrence, in the same cell, under the reader's scope on that argument.

- `positionHandler` opens the reader scope (`readAheadValues.ts`) on its one argument around its reading, entered in
  place and left in a `finally`, as its sibling `sizeHandler` does. A reader with one argument has no other occurrence
  calculated in that scope.

## Left out

- TRIMRANGE: its modes are calculated while its range is read, so a scope on the range would hand a mode written alike
  the range's value (`test_indexAreaReadOnce.ts` pins `TRIMRANGE(rows,SUM(rows)-3)` drawing per occurrence). It needs
  a scope its modes do not share: the INDEX area readers' piece on #279.
- A reader through another call (`ROWS(TRIMRANGE(…))`), a nested or rewritten choice (a reference call such as
  `INDEX` in a branch), an INDEX whose position is rewritten before it is calculated (`{1;2}+0*INDEX(A1,1)`) and a
  one-cell deciding table: later pieces on #279.

## Verification

- `tests/engine/test_decidingOperandsReadOnce.ts`: ROW and COLUMN are among the matrix readers.
- `tests/engine/test_indexAreaReadOnce.ts`: ROW and COLUMN join the reference readers that draw the area once.
- Without the scope these fail.
- Old and new answers compared over generated nonvolatile choosing calls and INDEX calls over unions under ROW and
  COLUMN, and over choices whose deciding operand reads another cell: no difference.
- Chains of ROW cells, plain and through the handoff, against main with and without `--jitless`.
