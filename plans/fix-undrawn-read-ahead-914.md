# An argument read ahead without a draw stands for the call's reading (part of #914)

## Problem

The evaluator reads a range place's argument ahead for its error (`rangeReadingOf`, argumentReadAhead.ts) and notes the
value (`rangePlaceReads`). Two readers then calculated such an argument again, where the same formula with it bound by
`LET` calculates it once:

- XLOOKUP's and XMATCH's one-value lookup array beside a lookup value written alike (`=XMATCH(E,E)`, E a chart):
  `readAheadTableIn` refuses a text written by another argument too, as the value may then be another place's reading.
- ROWS and COLUMNS over a call answering one value (`=ROWS(XMATCH(1,E))`, `=ROWS(LEN(SPARKLINE(…)))`): `sizeHandler`
  sized the argument by calculating it again.

## Rule (stated as what is permitted)

`rangePlaceReads` notes, with each value, whether reading it drew: a random call counted against the formula's cell, or
no cell to count against. `undrawnReadAheadTableIn` (computedRangeReads.ts) answers the value only where the text was
read once for the call, no draw was counted, and `readsAgainAlike` (rereadValueText.ts, pure) permits the text: written
only of numbers, array constants of numbers, operators, logical words and calls to `LEN`, `N`, `SPARKLINE`, `XMATCH` and
the calls a permitted LET may write (`NUMERIC_CALLS`). Such a text reads no cell, name, workbook function, clock or text
(no string literal or `&`, which may read as a date in the year a read sees), and no argument but the call's first writes
it alike besides (a lookup reads its value after the range places are read ahead), so reading it again, at its place or
there, answers this value and leaves draws and charts where the LET form does. An unused fallback written alike
(`XLOOKUP(B,A,{""},A)`) keeps main's reading.

- `calledGrid` (lookupReading.ts) searches a one-value lookup array by `readAheadTableOf`, else by this value.
- `sizeHandler` (lookup.ts) sizes an argument as one cell only where its value is that one reading and the reading is
  one cell holding no error; such a text names no reference, so main reads it again as that same one cell.

Anything else reads as on main: a reading that drew (a fold handing a draw by name keeps #953's path), a Database call
(its criteria cells' draws are not counted), a cell or range read, a workbook function, text, a text read twice.

A chart drawn by a later argument (`XLOOKUP(E,E,…,LEN(SPARKLINE({3,4})))`) is now the one the cell shows, as in the LET
form, where main showed the lookup array's chart drawn again after it.

## Left out (so part of #914)

- An aggregate's declined XLOOKUP pick (`=SUM(XLOOKUP(2,E,B1))`): the lookup array is calculated by the reference probe,
  by the aggregate's pick, and by its range reading, separate readings of the call with no value shared between
  them.
- A lookup array written alike as the return array (`XLOOKUP(2,E,E)`), read at two range places.
- A Database call whose criteria draw nothing: no count tells it from one whose criteria draw.
- An argument reading a cell or range (`LEN(SPARKLINE(B2:B3))`), a workbook function or text: read again.
- A choice whose LET form reads its decider more often (`IF(LEN(SPARKLINE({1,2}))+1,TRUE,FALSE)`) now calculates fewer
  times than that form; LET is the target for the count only where it does not add readings of its own.

## Proof

- `tests/engine/test_undrawnReadAhead.ts`: the issue's rows; generated one-value texts in each match mode and under
  ROWS/COLUMNS against their LET forms (answer, draws, chart calls); drawing Database criteria, a drawing fold, a
  Database call, reference- and table-answering arguments pinned at main's answers (those blocks pass on main; the
  LET-form blocks fail there); the pure rule both ways.
- Differential over generated XMATCH/XLOOKUP/ROWS/COLUMNS formulas (charts, drawing and plain Database calls, draws,
  references, tables, errors, blanks), run on main and on the branch: no answer or draw changed and no count rose.
- Workbook functions (an overlay counting its calls) and text read across a year change are pinned at main's answers.
