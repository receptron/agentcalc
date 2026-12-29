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

The rule is stated as what is kept, not as the forms that must move (round 2 was the third finding on one
rule). The formula is scanned once, in pieces; a piece is kept as written only when it is:

- a text literal (`""` inside);
- a sheet qualifier outside a table's brackets: a sheet name directly before its `!` (not `!=`, the engine's
  not-equal), bare (`Q1!`) or quoted (`'Data A1'!`, `''` or a `"` inside); or a 3-D span the engine itself
  reads (`Jan:Mar!B2`, `'Data A1' : End!B2`, `Jan:'End'!A:A`, spaces allowed around `:`): its `!` followed by
  a cell, an area, whole columns or rows (spaces allowed around their `:`), and its bare ends not spelled as cells (`isCellLikeSpanEnd`, the rule `threeDReferences.ts` applies, now in
  `sheetReference.ts`).

Everything else is code and moves exactly as before, so `Q1:Q3!B2` moves `Q1` (the engine reads it as a
cell), `C2:Data!C2` and `Plain!A1:Plain!A2` move both cells, `C2!=100` moves C2, and inside a table's
brackets (`T[Q'#1]`, `T[A1!]`) a `'` is an escape and only text literals are kept. The scan reads each
piece once: closing quotes are computed from the end over UTF-16 offsets, bare names and span ends are
read once per place, a surrogate pair (and only a pair) is stepped over whole, and where each table bracket
closes is paired in one pass (an unmatched `[` leaves later brackets paired), so the work stays linear in
the formula's length.

## Scope

Only `shiftRelativeRows`; its one caller (`computedTest` in `database.ts`) is unchanged. Out of scope: the
#870 work in PR #934.

## Verification

- Old and new side by side over generated criteria: identical on every formula without a sheet name; on
  formulas with sheet names, new equals old run with each sheet name swapped for a harmless name and swapped
  back.
- `tests/engine/test_criteriaShift.ts`: sheet names kept (bare `Q1`, `A1`, `R1C1`, `XFD1048576`, 3-D spans with
  bare or quoted ends, book forms, quoted with `''` and `"`), cells still moved (qualified and partly
  qualified range ends, chained ranges, a cell-like span start, table escapes, an unclosed `'`),
  a generated check against an independent oracle built from the parts, and the DSUM case end to end. The kept-name tests and the generated check fail on main.
