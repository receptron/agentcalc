# fix: AGGREGATE's reference form takes drawn arguments as bound by LET (closes #196)

## Problem

What #196 still listed: AGGREGATE's reference form (functions 1–13) calculated an argument that answers anew more
than once. With a workbook function K answering 10, 20, … on each call, `AGGREGATE(9,6,A1:A4,K())` called K three
times and summed the third answer. With built-in draws, measured beside the same arguments bound by `LET` (answer,
and the draw a trailing `RAND()` follows):

- `readFourth` read the fourth argument ahead to tell its kind, and the inner function read it again
  (`AGGREGATE(9,4,RANDARRAY(2),RANDARRAY(2))` took a draw more);
- the read ahead drew the fourth before the third (`AGGREGATE(9,6,RANDARRAY(2),RAND())` answered from swapped draws);
- with errors left out, `withoutErrors` calculated the argument, wrote a one-cell answer back as its text, and the
  inner function drew it again.

## Change

`LET` binds each such argument once, in written order, before the call reads anything. AGGREGATE now does the same:

- `aggregateDrawnValues.ts` `isDrawnValue`: the text may answer anew (`evaluatesAlike` false: a drawing built-in or a
  workbook function), writes no range, sheet or grouped list, and every other name in it is one `keepsReading`
  permits, or it writes no reference at all (so a choice or lookup in it picks only values; `INDIRECT`, charts and
  Database functions stay out).
- `aggregate.ts` `drawnArguments`: for functions 1–13, every such argument is calculated once, in written order, ahead
  of the fourth argument's reading, the references, and a refusal. `readingUnused` leaves a drawn fourth unread.
- `overReferences` hands each one on as its value (`drawnValueHanded`): its cells as one array constant (numbers as
  JavaScript prints them, which an array constant reads back), each error ahead as its own error argument (an array
  constant reads an error element as text), errors left out where the options skip them, blanks left out.
- `keepsReadingOf`: `keepsReading`'s rule for one name, exported for the predicate.

## Decided with Codex, not changed

- A computed argument that answers alike (`SEQUENCE(3)`) is still calculated more than once. No answer can differ;
  keeping it would move evaluation timing for spills, diagnostics and blanks.
- A choice of references (`IF(RAND()>0.5,A1:A3,B1:B3)`) stays with #279.
- A drawn argument that writes a reference beside a call that may answer one (`RANDARRAY(2)+INDEX(A1,1)`), names a
  LAMBDA's parameters (`MAP(RANDARRAY(2),LAMBDA(z,z))`) or draws a chart is read as before.

## Verification

- `tests/engine/test_aggregateDrawnValues.ts`: the predicate both ways; the hand-off for numbers, logicals, text,
  errors, blanks and a negative value too small for a decimal.
- `tests/engine/test_aggregateDrawnTables.ts`: functions 1–13 × options 0, 3, 4, 6 × drawn arguments (tables, one
  cell, a scalar, errors, a choice of values, `TAKE`) × four call shapes against the `LET` form; a refused call; the
  spill a drawn argument reads ahead of a reference; a workbook function. Red on main's source.
- `tests/engine/test_aggregateReferencesReadOnce.ts`: two pins of main's extra draws now equal their `LET` forms.
- Scratch differential: every AGGREGATE call of a grid over arguments that draw nothing answers as on main; the
  grid of all options 0–7 matches `LET` on the branch.
