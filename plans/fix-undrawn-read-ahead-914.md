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
no cell to count against. `undrawnReadAheadTableIn` (computedRangeReads.ts, pure) answers the value only where the text
was read once for the call, no draw was counted, and the text names no built-in that may read formula text from cells (a
Database function, whose criteria cells' draws no count sees, also bound to another name). Such a text was read ahead,
so it answers alike, and reading it again, at its place or where another argument writes it alike, answers this value.

- `calledGrid` (lookupReading.ts) searches a one-value lookup array by `readAheadTableOf`, else by this value.
- `sizeHandler` (lookup.ts) sizes an argument as one cell only where it answers a value by its grammar
  (`answersValueByGrammar`: an outer value operator, or one call to a built-in answering no reference), its value is
  that one reading, and the reading is one cell holding no error. Main reads such an argument again as that same one
  cell.

Anything else reads as on main: a reading that drew (a fold handing a draw by name keeps #953's path), a Database call,
a text read twice, an argument that may answer a reference or a table.

## Left out (so part of #914)

- An aggregate's declined XLOOKUP pick (`=SUM(XLOOKUP(2,E,B1))`): the lookup array is calculated by the reference probe,
  by the aggregate's pick, and by its range reading, separate readings of the call with no value shared between
  them.
- A lookup array written alike as the return array (`XLOOKUP(2,E,E)`), read at two range places.
- A Database call whose criteria draw nothing: no count tells it from one whose criteria draw.

## Proof

- `tests/engine/test_undrawnReadAhead.ts`: the issue's rows; generated one-value texts in each match mode and under
  ROWS/COLUMNS against their LET forms (answer, draws, chart calls); drawing Database criteria, a drawing fold, a
  Database call, reference- and table-answering arguments pinned at main's answers (those blocks pass on main; the
  LET-form blocks fail there); the pure rule both ways.
- Differential over generated XMATCH/XLOOKUP/ROWS/COLUMNS formulas (charts, drawing and plain Database calls, draws,
  references, tables, errors, blanks), run on main and on the branch: no answer or draw changed, no count rose, and every
  lowered count of a shape with a LET form equals that form's.
