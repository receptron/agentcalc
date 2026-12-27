# fix: TRIMRANGE of a plain INDEX whose area draws draws once (part of #803)

## Finding

`=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))))` drew three times and `=TRIMRANGE(…)` alone twice: an
INDEX with plain positions is no `liftedIndexCall`, so #724's rule did not leave it for TRIMRANGE's scoped read, and
the root resolution and TRIMRANGE each read it.

## Scope

One family of #803, as #805's discussion asked: one family per PR.

- `leftTrimRange` (referenceCalls.ts) also leaves for TRIMRANGE's scoped read an INDEX that does not lift over its
  positions whose area is written other than a plain number (`plainDrawnAreaIndexCall`), where the cell's formula is
  that TRIMRANGE call alone or the one argument of SUM or COUNTA (`PLAIN_INDEX_KEEPING_READER`). The permitted list is
  #724's (`keepsItsDraw`, `isPlainLiftedIndex`) with its readers narrowed by one.
- SINGLE is left out: it reads its argument's area again in its own scope, so the widening there still drew three
  times and answered from a later draw. It belongs with #803's ROWS / ISREF / SINGLE family.
- A range ending at such an INDEX (`SUM(A1:INDEX(…))`) is unchanged: widening `resolveIndexRanges` too turned a correct
  answer into #VALUE!.
- Left for later PRs: ROWS / ISREF / SINGLE of a lifted range end; reads inside another reader's scope.

## Verification

- A throwaway harness ran TRIMRANGE and range ends over INDEX calls (lifting or not, unions of several shapes, positions
  plain, zero or arrays) with areas drawn by arithmetic, ROUND, a choice and nothing, modes written or not, alone and
  under SUM, COUNTA, SINGLE, ROWS and others, with scripted draw sequences, on origin/main and on this branch. Every
  changed row is TRIMRANGE alone, under SUM or under COUNTA; none draws as many times or more than on main, and every
  changed answer comes from the first draw.
- `tests/engine/test_plainIndexTrimRangeDraw.ts` goes red on main.
