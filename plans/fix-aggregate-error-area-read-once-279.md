# AGGREGATE's k reads an INDEX area drawn to an error once (part of #279)

## Problem

`=AGGREGATE(14,4,A1:A4,INDEX((A1:A2,A3:A4),{1,2},1,IF(RAND()<0.5,1,0)))` drew twice and answered from the second draw.
AGGREGATE reads its fourth argument for what it names (`referenced`, which opens the reader scope of #572), then, where
that reading kept no value, calculates it again to lift over it (`withLiftingValue`). Two things kept the second
calculation from taking the first draw:

- `liftedIndexReference` kept the area it read only when the area named an area; an area drawn to an error kept nothing.
- The scope `referenced` opens ends with the reading, so the calculation after it ran outside any scope.

## Change

What is PERMITTED, as in #572: a value passes from a reading ahead to the calculation of the same occurrence, in the
same cell, under the reader's scope on that argument and no other.

- `liftedIndexReference` keeps the area it read whatever it answered, an error included.
- AGGREGATE opens the reader scope on its fourth argument around both its reading and its calculation again
  (`readFourthKeeping`), where k holds an INDEX call: only an INDEX call keeps what its reading read. It reads through
  `referencedInReaderScope`, the form of `referenced` that opens no scope of its own (both made once by one factory, each
  with two arguments), so what it keeps is still there for the calculation. Any other k is read as on main,
  chosen inline in `aggregateOver`, so a chain of cells through it costs no extra frame.

## Left out

- OFFSET over an INDEX taken element by element: its base names no reference (#642's left out).
- `ROWS`, `AREAS`, `CELL`, `ROW`, `ISREF`, `COUNTA`, `COUNTBLANK`, `SUBTOTAL`, `SUM` and `LARGE` over such an area
  already draw once. `TRIMRANGE` and `SINGLE` are their own pieces on #279.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: AGGREGATE's k whose area draws to an error answers from the one draw, as
  that area written there would; two such calls written alike draw once each. Without either half of the change, both
  tests fail.
- Old and new answers compared over generated nonvolatile AGGREGATE calls, with k an INDEX over unions, positions and
  areas (errors, choices, arrays, cells), and with choices decided by a table: no difference.
- Chains of AGGREGATE cells against main, with and without `--jitless`, through k as an INDEX, a choice and arithmetic,
  and of `SHEET` cells: equal.
