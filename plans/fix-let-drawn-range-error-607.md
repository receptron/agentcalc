# fix: a LET binding a draw at a range place fails the call with its error (#607)

## Problem

`=COUNTIF(LET(x,RAND(),x/0),1)` and `=SUMIF(LET(x,RAND(),x/0),1)` answered 0, where the same LET drawing nothing
answers `#DIV/0!`. A drawing argument the range readers keep is read once and its one error fails the call, but
`computedRangeReads.ts` declined any argument writing a bare name, taking it for a callback the call might invoke. The
guards below permit the LET bindings that are plain values.

(The issue's first row, a drawless LET that may answer a table, is already fixed on main.)

## Fix

`keepsDrawnNames` permits a bare name where the argument, at one of the call's range places, is one whole LET call that
binds the name at that place (`bindingScopes` / `isBoundAt`), spelled as no built-in, its bracket closing at the
argument's end, and naming no cell, sheet, INDIRECT, OFFSET or INDEX: a LET that may answer a cell keeps the old reading,
since a cell's error is no failure of the call. An argument still holding a LAMBDA once one called where it is written is inlined
keeps the old reading, since its names stand for a callback's arguments, and so does a LET anywhere but a range place
(AGGREGATE's arguments among them, whose own reading `test_aggregateDrawnTables.ts` pins).

## Tests

`tests/engine/test_letDrawnRangeError.ts`: a generated set of drawing LETs at selected range-reading callers against the same
LET drawing nothing, each drawing once; the issue's rows; the error kept ahead of a later draw; a LAMBDA left as a callback (MAP's) as before, one called where it is written read as its body.

## Left open

- A LET whose body hands a LAMBDA on as a callback (`COUNTIF(LET(x,RAND(),MAP({1},LAMBDA(v,v/0))),1)`) still answers 0.
- A binding name spelled as a built-in (`LET(rand,RAND(),rand/0)`) reads as before.
- A LET beside other text at a range place (`COUNTIF(LET(x,RAND(),x/0)+1,1)`) reads as before.
- A LET naming a cell, a sheet or a reference call reads as before.
- "Drawn once" is per scalar call: a call lifted over an array criterion (`COUNTIF(LET(x,RAND(),x/0),{1;2})`) draws once
  per element, and an argument that fails the call before the reader runs (`SUMIF(…,1,NA())`) answers first, both as
  on main.
