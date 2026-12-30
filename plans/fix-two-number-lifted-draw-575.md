# fix: a draw among a two-number function's lifted arguments is drawn once (part of #575)

## Problem

`QUOTIENT`, `MROUND`, `COMBIN`, `COMBINA`, `PERMUT` and `ATAN2` given an array where they take one number answer
element by element, and a scalar draw among their other arguments was drawn again for every element:
`=TEXTJOIN(",",,QUOTIENT({7;9},RAND()*5+1))` differs from `=LET(r,RAND()*5+1,TEXTJOIN(",",,QUOTIENT({7;9},r)))`.
`ROUND`, `POWER`, `MOD` and the others built on mathematical.ts `overNumbers` already draw once (#730).

## Change

Add the six to `READS_NUMBERS_IN_ORDER` (drawnOperands.ts), the list of functions permitted to spread a lifted draw.
Their handler is more-mathematical.ts `ofNumbers`: each of its fixed two arguments is read as a number in written
order, so given numbers before the draw every element reads it, the condition the list states. Nothing else changes:
every other rule of #730 (one drawing call and no other, the whole argument kept by the call's own reading, every
element before it a finite number, tables reading alike again) still decides whether the draw is spread, and any
call failing one reads as on main.

The list stays a permitted list. Other element-by-element functions (`BITAND` and the other bit functions, `DELTA`,
`GESTEP`, the text and date functions) are left out; each needs its own check of the order its handler reads in.

## Not in scope

The rest of #575: choosing functions, the lookup instances, a draw in an argument that also holds a table
(`ABS({1;2;3}+RAND())`), an argument before the draw that is not exactly one table, and #731.

## Verification

- `tests/engine/test_liftedSpreadDraw.ts`: each of the six answers as its LET form on either side of a constant, a
  range and a drawn table; an element before the draw holding no number keeps main's per-element draws; `QUOTIENT` is
  marked and `BITAND` is not. The answer tests fail on main.
- Run beside main over generated calls (the six, `ROUND` and `BITAND` × tables × draws × wrappers × argument order ×
  a third or empty argument): every answer that changed is now the LET form's, only the six changed, and no LET form
  changed.
