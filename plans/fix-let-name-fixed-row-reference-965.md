# fix: a bound name spelled as a column is not written into a reference with a fixed row (#965)

## Problem

`substituteName` (`nameBinding.ts`) writes a bound name in wherever its spelling starts a word that no name character,
`$`, `!` or quote precedes. In `A$1` the word is `A` (a name stops at `$`), so a LET name, LAMBDA parameter or defined
name spelled `a` was written into the reference: `LET(a,5,SUM(A$1))` read `SUM((5)$1)` and answered `#VALUE!`.
`A1`, `$A1`, `$A$1` and `S!A$1` were already safe (the word is `A1`, or `$` / `!` precedes it). LET, LAMBDA calls
(and the parameter probes built on them) and unqualified defined names (`definedNameExpansion.ts`; a sheet-qualified
name is written from whole tokens) all go through `substituteName`, so all three were affected.

## Change

- `src/engine/fixedRowColumn.ts` `isFixedRowColumn(word, after)`: the word is one to three ASCII letters, `after`
  starts with `$` and row digits that no letter, digit, `_`, `$` or `.` continues (the `.` of a trim operator excepted,
  spaces allowed before its colon as the range operator allows them: `A$1.:A9`, `A$1. :A9`), and the cell they spell lies on Excel's grid.
- `writtenUse` in `nameBinding.ts` leaves such a word as written, as it already leaves a word followed by `!`.

## Left out

- A word past the grid (`XFE$1`, `A$0`, `A$1048577`) is still written in: neither reading is a reference, and both
  answer as before.
- Column ranges (`A:A`, `A:$A`) were already read as ranges in a LET and are unchanged.
- The draw-once vetoes that look for LET or a drawing or sampler function's name (`drawingArgument.ts`,
  `heldDecisions.ts`) also read `LET$1` or `LHS$1` as that name. They only decline a draw-once reading, so such a
  formula draws as before; they are a separate rule, filed as #970.

## Verification

- `tests/engine/test_fixedRowColumn.ts`: the rule in both directions (fixed rows in any case and beside range, trim,
  operator and bracket characters; no row, a spaced or doubled `$`, a row continued by a name character, off-grid cells,
  non-column words); generated columns and rows across the grid left as written, and the same name without a fixed
  row still written in; the issue's formulas, trim ranges, and the LAMBDA and defined-name forms (a defined name holding a
  LAMBDA included) read through the engine; a LAMBDA
  whose parameter is spelled as the column still binds a drawing argument once.
- `tests/engine/test_letDrawnCatcherBinding.ts`: a catcher falling back to `A$11` beside a LET name `a` was pinned as
  read outside the permitted shape, which held only because the name broke the fallback; it now answers as its
  two-step form.
- Differential run of the previous `substituteName` beside the new one over generated texts and bindings (text,
  reference, line-range, call-keeping, function-name and LAMBDA bindings): every difference is a text holding the
  bound name followed by `$` and a digit.
