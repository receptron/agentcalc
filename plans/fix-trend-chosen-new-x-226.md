# fix: TREND's chosen one new x is calculated once (part of #226)

## Problem

`trendHandler` reads new_x as a table (`gridRead`) to tell one value from many; at one value, `trendAtOneX` calculates
the argument again as a value (`singleNewX` → `collectArgumentValues`). For a choosing call the reference-aware table
reading and the value reading are separate calculations, so `TREND(known_y,known_x,IF(RAND()<2,5,6))` drew twice.

The two readings differ on purpose for some arguments: a referenced text cell is a number as a value but not as a table
cell, an array constant of text is #VALUE!, and an omitted LET binding reads as a blank grid but #VALUE! as a value. So
the table reading cannot simply replace the value reading.

## Fix

`newXFromTable` (`regression.ts`) uses the one-cell table reading only where it is the value, and falls back to the
existing path otherwise:

- a number, when the argument names no bound name and calls only built-ins that bind none (`namesNoBinding`);
- a written text or logical, when the argument is a choice of literals with no array constant (`writesOneValue`, over
  `isCellFreeChoice`), converted as the value path converts it.

Both predicates live in `src/engine/functions/tableCellAsValue.ts`.

## Scope

Only TREND's one-value new x. Left in #226: TRIMRANGE of a computed array that draws (`TRIMRANGE(IF(RAND()<2,SEQUENCE(3),1))`
still draws twice). GROWTH, FORECAST, GLM trials, T.TEST, MAD, ROMAN, ROLLING, OLS and FIRWIN take one draw on main.

## Verification

- `tests/engine/test_trendChosenNewXOnce.ts`: one draw for each choosing call, red on main; answers pinned to main's
  for the arguments whose readings differ; both directions of both predicates.
- Old and new over generated TREND formulas (choices of numbers, text, logicals, blanks, references, array constants,
  LET bindings): no answer differs.
