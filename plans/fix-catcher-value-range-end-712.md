# fix: a catcher beside `:` whose first argument answers a value passes its fallback reference (#712)

## Finding

`passedReference.ts` followed an IFERROR or IFNA beside `:` only for a plain cell first argument, or one that draws.
A calculated first argument answering alike (`1/0`, `NA()`, a LET name's `d/0`) was left to the call's own reading,
which answers a value, so `=SUM(IFERROR(1/0,A1):A3)` answered #VALUE! and `=SUM(A1:IFERROR(1/0,A3))` read `A1:0` as
a time.

## Rule

The drawn first argument's reading (#689) now also takes a first argument that answers a value, never a reference, by
its grammar (`valueGrammar.ts`). Only these forms are permitted, outer brackets aside:

- a value-answering operator outside every bracket (arithmetic, comparison, joining, percent, a leading minus, a plus
  between operands);
- one whole call, its bracket touching its name, to a public built-in function that is not one of Excel's
  functions `valueCallRangeEnd.ts` lists as possibly answering a reference beside `:` (the choosing calls, INDEX,
  OFFSET, INDIRECT, XLOOKUP, TAKE, DROP, TRIMRANGE, ANCHORARRAY, LET, LAMBDA) nor SINGLE.

Anything else (a bracketed reference, a choosing or lookup call, a name, a spill, an intersection) is read as on main,
since reading it as a value would lose the reference it passes. The first argument is calculated once; where the call
catches its value the fallback cell is passed, else the range end's error, so that reading never calculates it again.
The catcher then costs what an IF or CHOOSE beside `:` in its place costs on main: a plain nest reads its core once, a
position never reached (`NA()+SUM(A1:IFERROR(x/0,A3))`) decides it once ahead, and a LET binding evaluated more than once
reads it once per evaluation. The answer is unchanged by any of these. Only a
first answering alike discounts a LET name's one held value in the lift check, written alone or inside an elementwise
call lifted over nothing else (`SQRT(-d)`): a draw beside one is held back as on main.

A lift over a LET name's held value (`LET.VALUE(n)`) that is one value keeps one value, so it no longer counts as a
lift over a table; this lets `LET(d,1,SUM(IFERROR(d/0,A1):A3))` through, and the same for a name bound to a draw.

## Answers that change

- The issue's table, `IFNA(NA(),…)` and `IFERROR(SQRT(-1),…)` pass the fallback reference.
- A nest `SUM(A1:IFERROR(SUM(A1:IFERROR(…,B2)),B2))`: a level whose inner SUM is #VALUE! now passes B2, as Excel does.

## Tests

- `tests/engine/test_catcherValueRangeEnd.ts`: the issue's cases, LET-bound names, the range end's error, and forms
  read as on main.
- `tests/engine/test_valueGrammar.ts`: the permitted forms and the refused ones.
- `tests/engine/test_passedReference.ts`, `tests/engine/test_passedReferenceReading.ts`: the reader's new form, plain
  nest counts unchanged at every depth, and a LET-bound nest counting as its IF form does.
