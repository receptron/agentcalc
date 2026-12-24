# fix: AGGREGATE's reference form reads drawn tables as bound by LET (closes #196)

## Problem

What #196 still listed for AGGREGATE's reference form (functions 1–13): a computed argument written twice, and one
that draws nothing, are calculated again. Measured beside the same arguments bound by `LET` (answer, and the draws a
trailing `RAND()` follows):

- `AGGREGATE(9,4,RANDARRAY(2),RANDARRAY(2))` took one draw more: `readFourth` read the fourth argument ahead to tell
  its kind, and the inner function, finding the text written twice (so not kept), read it again.
- With the fourth argument written once, the read ahead drew it before the third
  (`AGGREGATE(9,4,RANDARRAY(3),RANDARRAY(2))` answered from swapped draws).
- With errors left out, a drawn table answering one cell (`RANDARRAY(1,1)`) was read as a value, written back as its
  text, and drawn again by the inner function, at any place.

## Change

- `aggregateCalculated.ts`: `isDrawnTable` — a calculation that draws (`drawsAnew`, now exported from
  `computedRangeReads.ts`), answers a table and passes `keepsReading` (no reference-answering, chart or Database call).
- `aggregate.ts` `readingUnused`: functions 1–13 leave such a fourth argument unread ahead. Its kind is told
  "undecided" from its text, as before, so nothing is lifted or refused, and the inner function reads it in its turn.
- `aggregate.ts` `withoutErrors`: such a table that answered one cell is handed on as that one-cell table (`{v}`), an
  error dropped as before.

## Decided with Codex, not changed

A computed argument that draws nothing (`SEQUENCE(3)`) is still calculated more than once. No answer can differ; it is
a cost, and keeping such values would change evaluation timing for spills, diagnostics and blanks. #196 closes with that
recorded. A choice of references (`IF(RAND()>0.5,A1:A3,B1:B3)`) stays with #279.

## Verification

- `tests/engine/test_aggregateDrawnTables.ts`: functions 1, 2, 3, 4, 9, 12 × options 3, 4, 6, 7 × four drawn tables ×
  four call shapes, each against the `LET` form (answer and trailing draw); written-twice draw counts; non-drawing
  controls. Red on main's source.
- Scratch differential: the same grid on main and the branch against `LET`; and a grid of AGGREGATE calls over
  arguments that draw nothing (functions 1–15, five options, references, arrays, errors, choices, lookups), main vs
  branch: answers identical.
