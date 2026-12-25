# SINGLE reads its argument's drawn values once (part of #279)

## Problem

`=SINGLE(IF(RANDARRAY(1,A2)<0.2,1,2))` and `=SINGLE(INDEX((A1:A2,A3:A4),{1;2},1,IF(RAND()<0.5,1,2)))`, and the same
written with `@`, calculated the draw twice. `singleHandler` (`functions/single.ts`) reads its argument for the
reference it names (`referenceNamedBy`), which decides the choice or reads the INDEX area ahead, and then calculates the
argument as a value. #572 and #593 hand those values on only inside a reader scope opened on the argument, and SINGLE
opened none. ROW and COLUMN, which read the same way, open one since #633.

## Change

What is PERMITTED, all else refused, as in #572, #593 and #633: a value passes from a reading ahead to the calculation of
the same occurrence, in the same cell, under the reader's scope on that argument.

- `singleHandler` opens the reader scope (`readAheadValues.ts`) on its one argument around its reading, entered in place
  and left in a `finally`. A reader with one argument has no other occurrence calculated in that scope.

## Left out

- `@` of a reference is replaced by the cell it picks before the formula is evaluated and reaches no handler; it draws
  nothing.
- A reader through another call, a nested or rewritten choice, and a one-cell deciding table: later pieces on #279.

## Verification

- `tests/engine/test_decidingOperandsReadOnce.ts`: `SINGLE` and `@` join the matrix readers.
- `tests/engine/test_indexAreaReadOnce.ts`: `SINGLE` and `@` join the reference readers that draw the area once.
- Without the scope these fail.
- Old and new answers compared over generated nonvolatile choosing calls and INDEX calls over unions under SINGLE and
  `@`, and over choices whose deciding operand reads another cell: no difference.
