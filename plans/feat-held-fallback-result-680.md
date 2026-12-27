# Feat: hold a fallback calculated from drawing references (#680, sixth step)

## Problem

A held FILTER if_empty or XLOOKUP if_not_found had to be a drawing reference itself. A fallback calculated from one,
`SUM(OFFSET(A1,RAND(),0))` or `OFFSET(A1,RAND(),0)*2`, was drawn ahead even where the call found something:
`XLOOKUP(1,…,SUM(OFFSET(A1,RAND(),0)))&"|"&RAND()` was "1|0.8" / 2 and `ROWS(FILTER(A1:A2,A1:A2>0,SUM(OFFSET(A1,RAND(),0))))`
2 / 1, where the fallback is never read.

## Design (the #680 consult's step 6)

- `heldFallbackResult.ts` (pure): `isHeldResult` permits an aggregate (SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, PRODUCT)
  whose arguments are references `isHeldReference` permits and written numbers, cells or ranges, at least one a held
  reference; or a held reference computed with a number written before or after it (`+ - * /`).
- `filterOccurrences.ts`: such a fallback is held whole, as a `result` span; its formula takes the range forms (a
  calculated fallback is no whole reference).
- `occurrencesHeld.ts`: a `result` span is reserved like a reference. The one time its call reads it, its references
  are resolved in the order written (`resolvedHeldReference`, a range's ends too), written into it as the references or
  errors they are, and it is calculated, its value written in as a literal (or held as a value), so the aggregate reads
  its references as references (a blank or text cell skipped) and in its turn.
- Nested choices (`IF(…,OFFSET(…),…)`, `CHOOSE`) already read only the selected branch; pinned unchanged.

## Left out

- A fallback holding a draw of its own beside the references, references computed together (`ref+ref`), criteria
  functions (`SUMIF`), and anything past the grammar: read as on main.
- LET/LAMBDA lifetimes, sheets, whole references and spills: later steps of #680.

## Tests

- `tests/engine/test_heldFallbackResult.ts`: hits leave it undrawn, misses calculate it in its turn (aggregate reading
  of blank, error and range references), its value or error answered to the reader, once under a retry and among
  lifted keys, a drawn mode first and a found sibling not at all, rows left as on main, and a generated comparison
  against a formula calculating the fallback only on a miss. Rerun a seed with `HELD_RESULT_SEED=<seed>`.
- `tests/engine/test_heldFallbackResultText.ts`: the grammar, permitted and refused.
