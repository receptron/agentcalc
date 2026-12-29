# fix: a computed Database criterion keeps a sheet name that looks like a cell (#938)

## Observed (reproduced on main)

`shiftRelativeRows` (`src/engine/functions/criteriaShift.ts`) moved a sheet name spelled like a cell:
`Q1!$A$1>0` became `Q2!$A$1>0`, `'Data A1'!$A$1>0` became `'Data A2'!$A$1>0`, and with the criteria's sheet
prefix the name was itself prefixed (`Data!Q1!$A$1`). Through `DSUM(Data!A1:C5,"Profit",Data!E1:E2)` with
E2 `=C2>Q1!$A$1` the cell answered `#REF!`, and with `'Data A1'` it answered 0; the same criterion over a sheet
named `Plain` answers the expected sum.

## Cause

The cell-reference pattern ran over all code outside string literals, so the letters and digits of a sheet
qualifier, bare or quoted, matched as a cell.

## Fix

- The formula is read with the engine's own tokenizer (`formulaTokens`), and the stretches that hold no
  reference to move are kept as written: text literals, quoted sheet names (`''` inside, or a `"`), and a bare
  sheet name that `bareSheetNameAt` reads, before its `!` or opening a 3-D span (`Q1:Q3!`).
- Every other match is moved and prefixed exactly as before.

## Scope

Only `shiftRelativeRows`; its one caller (`computedTest` in `database.ts`) is unchanged. Out of scope: the
#870 work in PR #934.

## Verification

- Old and new side by side over generated criteria: identical on every formula without a sheet name; on
  formulas with sheet names, new equals old run with each sheet name swapped for a harmless name and swapped
  back.
- `tests/engine/test_criteriaShift.ts`: sheet names kept (bare `Q1`, `A1`, `R1C1`, `XFD1048576`, 3-D and book
  forms, quoted with `''` and `"`), cells still moved, a generated check against an independent oracle built
  from the parts, and the DSUM case end to end. The kept-name tests and the generated check fail on main.
