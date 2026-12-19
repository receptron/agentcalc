# CCA: run each distinct start once after an orthogonal first column (#97)

## Problem

In mode B, when Y's first non-zero column is exactly orthogonal to X, `firstWeights` (`pls-math.ts`) runs the power
method from every later Y column and keeps the most correlated pair. Each run costs a pass over Y's width, so the
fallback's time grows with the square of Y's width. A sheet whose later columns repeat one column (the issue's
`{a;a;a+1}` across to XFD) spends nearly all of it running the same start again.

## Change

`distinctAfterFirst` (its own file, pure) gives the columns after the first without any column equal to an earlier
one, the first included, in order. `firstWeights` runs only those.

Why the answer cannot change:

- the stepper is a pure function of the start, so equal starts end in equal pairs with equal strength;
- `strongestStart` keeps the earlier pair on a tie, so a later equal start is never the one kept;
- a start equal to the first leaves the X weights at 0 as the first did, and is skipped either way.

Equality is entry by entry as written: −0 and 0 differ, NaN equals NaN.

## Not in scope

A start that is a multiple of an earlier one gives the same normalised direction too, but telling that apart needs a
tolerance, and a near-multiple can end in a different pair. Not done here.

## Verification

- `tests/engine/test_distinctAfterFirst.ts`: order, duplicates of the first, −0, NaN, column lengths, the key's
  separator, copies. Each mutant of the function (first not seeded, keys joined without a separator, −0 read as 0, no
  dedup, no copy) turns it red.
- Differential: the old `pls-math.ts` beside the new over generated CCA inputs with repeated Y columns and orthogonal
  first columns, every part compared whole; identical on every seed run. A mutant keying on the first entry only
  differs.
- Timing on the issue's sheet: the old fallback grows with the square of the width; the new one with the width.
