# Feat: share a held XLOOKUP fallback across the keys it is lifted over (#680, fourth step)

## Problem

The third step held XLOOKUP's drawing if_not_found only for a scalar key. Over a written range of keys the fallback was
drawn where every key found its value, and a fallback moved by `IF(TRUE,…)` was drawn again for each key that missed:
`SUM(XLOOKUP(A1:A2,…,OFFSET(A1,RAND()*2,0)))` drew once with nothing missing, and
`SUM(XLOOKUP(A3:A4,…,OFFSET(A1,IF(TRUE,RAND()*2),0)))` read a draw per key.

## Design (the #680 consult's step 4)

- `filterOccurrences.ts`: an XLOOKUP key may also be a written range of the grid (`liftsKey`). The token written in
  place of the fallback is copied unchanged into every lifted element, so every missing key commits the same occurrence
  and reads its one resolution; each key's search stays its own.
- A lifted lookup is held only as the formula's one call (`LIFTED_XLOOKUP_FORMS`: the scalar forms without
  `POWER(@,@)`). A lifted call's operand siblings are read ahead of it, so a held sibling would draw out of written
  order; main reads such a formula in the same order, and it is left as on main.

## Left out

- `POWER` with a lifted lookup beside another held call (reads as on main).
- Keys or modes that draw, nesting, LET/LAMBDA lifetimes, sheets, whole references and spills: later steps of #680.

## Tests

- `tests/engine/test_xlookupLiftedOccurrence.ts`: the consult's A1:A2 / A2:A3 / A3:A4 matrix, plain and `IF(TRUE,…)`,
  as sums and as spilled cells; a shared error and blank; POWER as on main; a generated comparison of the spilled cells
  against a formula drawing the fallback first. Rerun a seed with `XLOOKUP_LIFTED_SEED=<seed>`.
- `tests/engine/passedReferenceSheet.ts`: `spilledAnswer` reads the block a formula spills into.
- `tests/engine/test_xlookupReferenceOccurrence.ts`: an erroring fallback's draw is pinned (`ROWS(… RAND()-2 …)`).
- `tests/engine/test_filterOccurrences.ts`, `tests/engine/test_drawingXlookupFallback.ts`: lifted keys permitted, and
  their refusals.
