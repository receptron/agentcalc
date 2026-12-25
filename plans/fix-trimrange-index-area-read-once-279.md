# TRIMRANGE reads an INDEX area that draws once (part of #279)

## Problem

`=TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,IF(RAND()<0.5,1,2)))` drew three times and trimmed the area the last draw
picked. TRIMRANGE reads its range for what it names (`rangeRead` → `argumentReading`), for the error it may be
(`trimmedReference` → `rangeArgumentError`), and, as an INDEX taken element by element names no reference, calculates
it as a value (`arrayAnswered`). #572 hands an INDEX area on from a reading to the calculation of the same occurrence
only inside a reader scope opened on that argument, and TRIMRANGE opened none.

A scope on the range alone was tried with ROW / COLUMN (#633) and refused: TRIMRANGE calculates its modes while the
range is read, so a mode written like the range (`TRIMRANGE(rows,SUM(rows)-3)`) took the range's kept area and two
occurrences shared one draw.

## Change

What is PERMITTED, all else refused, as in #572: a value passes from a reading ahead to the calculation of the same
occurrence, in the same cell, under the reader's scope on that argument and no other.

- `trimRangeHandler` opens the reader scope (`readAheadValues.ts`) on its range around its reading, entered in place
  and left in a `finally`.
- Each mode that calls something is calculated in a scope of its own, opened on that mode. A value is taken only from
  the innermost scope, so a mode cannot take what the range's reading kept, and the range's own calculation still can.
  A mode with no call in it (left out, or with no `(` outside a quoted sheet name) can take nothing and is read
  without a scope, as on main: a chain of cells through such a mode costs no more stack than it did.

## Left out

- `ROWS(TRIMRANGE(…))` and other readers through another call: the outer reader reads and calculates the TRIMRANGE
  twice. A later piece on #279.
- An INDEX whose position is rewritten before it is calculated (`TRIMRANGE(INDEX(A1:A4,{1;2}+IF(RAND()<0.5,1,2)))`):
  a later piece on #279.
- TRIMRANGE of an OFFSET over a picked INDEX: the OFFSET piece.
- An area drawn inside a call of its own (`INDEX(A1:A2,IF(RAND()<0.5,1,2))` as area_num) is not calculated as written,
  and can still draw more than once.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: TRIMRANGE trims the area the one draw picked (bare, summed, bound by LET);
  a mode written like the range draws on its own; two calls written alike, or one a LAMBDA calls per element, draw once
  each. The three TRIMRANGE rows of #572's "keeps nothing" pin move here with their new answers. Without the change
  these fail; without the modes' own scopes the mode test fails.
- Old and new answers compared over generated nonvolatile TRIMRANGE calls (written, union, INDEX, choice, LET, OFFSET,
  array and other-sheet ranges; every mode form; readers), and over choices decided by a table under TRIMRANGE
  readers: no difference.
- Chains of TRIMRANGE cells against main, with and without `--jitless`.
