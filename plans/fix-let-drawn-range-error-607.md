# fix: a LET binding a draw at a range place fails the call with its error (#607)

## Problem

`=COUNTIF(LET(x,RAND(),x/0),1)` and `=SUMIF(LET(x,RAND(),x/0),1)` answered 0, where the same LET drawing nothing
answers `#DIV/0!`. A drawing argument the range readers keep is read once and its one error fails the call, but
`computedRangeReads.ts` declined any argument writing a bare name, taking it for a callback the call might invoke. The
guards below permit the LET bindings that are plain values.

(The issue's first row, a drawless LET that may answer a table, is already fixed on main.)

## Fix

`keepsDrawnNames` keeps the argument where, at one of the call's range places, it is one whole LET call that `permittedValueLet.ts` permits. The rule says what is PERMITTED, after review kept finding
names it missed: the LET, its literals and errors blanked, is written only in numbers (no word or dot run on after one,
so `1A1` and `.A2` are cells), array constants holding no word, operators, brackets no deeper than MAX_BRACKET_DEPTH,
commas and words, with no word spaced from its bracket (`LOG10 (1)` is no call) and no LET inside beside other text
(`ABS(LET(y,RAND(),y)+0)`, which a range reader around it may read twice); the LET is whole as written, no error before
it hidden by blanking; a drawing call (RAND, RANDBETWEEN, RANDARRAY) is only the whole value of one of the outer LET's
names (`x,ABS(RAND())` reads as before, since the reader may read the value it feeds twice; the value is judged with
literals and errors blanked, so `x,#N/A RAND()` counts as whole), and, since the range reader may read the LET again, every called word is one of the calls in
`NUMERIC_CALLS` (computedRangeReads.ts), which answer from numbers, logicals and errors alone, and the LET writes no
string literal or `&` (text may read as a date in the year the second read sees): no reference, sampler (SAMPLE,
RANDOM.DRAW, LHS), clock (NOW, TODAY) or text call is permitted, some calls that would read rightly among them; every LET has an odd count of arguments, each name one word spelled as no cell or
built-in (a lone R or C and an off-grid cell such as XYZ1 are refused too, though the engine binds them); and every bare word is a name bound where it is written (a value sees the names declared before it, the body
all of them). Everything else keeps the old reading, some forms that would read rightly among them (an outer name, a
cell, a sheet, a range, a callback). A LET anywhere but a range place keeps the old reading too
(AGGREGATE's arguments among them, whose own reading `test_aggregateDrawnTables.ts` pins), and so does one in a call
the cell's formula does not write at its top (`topLevelCalls.ts`: inside another call or bracket, or written twice),
since a call around it may read it again, each read drawing anew; a formula the evaluator reads in pieces (one drawing
after the call, such as `…&RAND()`) cannot tell its calls apart, so it keeps the old reading too.

A lookup that reads its table in place (`drawnArgumentOrder.ts`) before a later drawing option fails there with the kept
LET's error or what it throws (`isRangeLetFailure`), so the option neither draws nor answers its own error first; any
other table it reads in place is replayed where the lookup reads it, as before. A LET before a later argument that draws
and may answer a table (`RANDARRAY(1,1)`, `RAND()+{1}`) keeps the old reading, since the lift probe reads that argument
before the range; so does a lifted `MATCH` whose drawing match type its probe reads, into a rewrite (`keepsDrawingArguments`) or not
(`readsDrawAhead`).

## Tests

`tests/engine/test_permittedValueLet.ts`: the permitted shapes and the refused ones, both ways.
`tests/engine/test_letDrawnRangeError.ts`: a generated set of drawing LETs at selected range-reading callers against the same
LET drawing nothing, each drawing once; the issue's rows; the error kept ahead of a later draw; a LAMBDA left as a callback (MAP's) as before, one called where it is written read as its body.

## Left open

- A LET whose body hands a LAMBDA on as a callback (`COUNTIF(LET(x,RAND(),MAP({1},LAMBDA(v,v/0))),1)`) still answers 0.
- A binding name spelled as a built-in (`LET(rand,RAND(),rand/0)`) reads as before.
- Another argument that may be a callback the call invokes, a bare bound name included (`COUNTIF(L,LET(y,1,y))`),
  keeps the LET's old reading (0, as on main).
- A LET after an earlier drawing argument (`SUMIF(A1,1+INT(RAND()*2),LET(…))`) reads as before: SUMIF and AVERAGEIF
  read their value range before the criterion, so failing on the LET would skip the criterion's draw. The first drawing
  argument is taken as written, before an earlier drawing range is settled into a value (`SUMIF(RAND(),1,LET(…))` reads
  as before, padded or not). A choice the cell decides ahead by a draw (`COUNTIFS(A1,IF(RAND(),A1,A2),LET(…),1)`) is
  held before any argument is read, as an outer LET binds it, so its draw does not count: the LET's error is answered,
  the draws taken in the same order as on main.
- A LET beside other text at a range place (`COUNTIF(LET(x,RAND(),x/0)+1,1)`) reads as before.
- A LET naming a cell, a sheet or a lookup or reference function, a name before its binding, a cell run into a number, or of an even
  argument count (`COUNTIF(LET(x,RAND(),x,x),1)`, 0 on main where the drawless form is #VALUE!) reads as before.
- A call lifted over an array criterion (`COUNTIF(LET(x,RAND(),x/0),{1;2})`) reads each element on its own, apart from
  the cell's formula, so it reads as before (0, a draw per element); an argument that fails the call before the reader
  runs (`SUMIF(…,1,NA())`) answers first, as on main.
