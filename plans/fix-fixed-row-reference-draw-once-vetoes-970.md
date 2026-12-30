# fix: a fixed-row reference spelled like LET, a sampler or an earlier LET name vetoes no draw-once reading (#970)

## Problem

Three checks that decline a draw-once reading look for a name by its spelling and read a cell reference with a fixed
row whose column is spelled as that name as the name itself:

- `drawingArgument.ts` `namesDrawOrLet` (`NAME_NOT_CALLED`): `LET$1`, `$LET$1` read as LET written other than as a
  call, so a LAMBDA call no longer binds its drawing argument once (`=LAMBDA(x,x+x+LET$1)(RAND())` drew twice).
- `heldDecisions.ts` `NAMES_SAMPLER` (`namesSampler`, `mayLead`, `decisionSpans`; `decisionsHeld.ts` too): `LHS$1`,
  `$LHS$1` read as the sampler LHS named, so a LET's drawn decision was not held.
- `letDrawsHeld.ts` `namesAny`: `A$1`, `$A$1`, `S!A$1`, `A$1:A$2` read as naming an earlier binding `a`, so the union
  probe declined to hold a LET's leading draw.

Each only declines an optimisation, so answers were the ones the extra draws give; with the reference spelled `LET1`,
`LHS1` or `A1` each formula drew once.

## Change

- `fixedRowColumn.ts`: `isFixedRowColumnAt(text, at)` is `isFixedRowCellAt` (#969) with a `$` allowed before the column
  (no word character before that `$`), and `runsOutsideFixedRowCells(pattern, text)` lists a global pattern's runs
  that start no such column.
- The three checks read their runs through `runsOutsideFixedRowCells`; their patterns gain the `g` flag.

`isFixedRowCellAt` itself is unchanged, so `substituteName` reads exactly as before (it already reads no name after `$`).

## Left out

- Column ranges spelled as these names (`LET:LET`, `$LHS:$LHS`) still decline the draw-once reading, as #969 left
  column ranges out.
- Cells past the grid (`LET$0`, `XFE$1`) are no references, and still decline.

## Verification

- `tests/engine/test_fixedRowDrawVetoes.ts`: the predicate in both directions; the issue's formulas and the union
  probe's forms read once through the engine; a drawing binding naming an earlier name beside such a cell still declines; the decisions and leading draw `decisionSpans` holds beside `LHS$1` are the ones it holds beside `LHS1`, more than beside the sampler named; generated columns
  (`LET`, `LHS`, either case, `$` before or not) and rows across the grid in each shape answer and draw as the
  relative-row form. Each fix site restored to main's code alone turns the suite red.
- Differential run of main's three modules beside the new ones over generated texts (`namesDrawOrLet` under both quote
  rules, `namesSampler`, `bindsDrawFirst`, `letWithLeadingDrawsHeld`): every difference is a text holding a fixed-row
  cell's column, and goes from declining to reading once.
