# fix: a LET binding a draw at a range place fails the call with its error (#607)

## Problem

`=COUNTIF(LET(x,RAND(),x/0),1)` and `=SUMIF(LET(x,RAND(),x/0),1)` answered 0, where the same LET drawing nothing
answers `#DIV/0!`. A drawing argument the range readers keep is read once and its one error fails the call, but
`computedRangeReads.ts` declined any argument writing a bare name, taking it for a callback the call might invoke; a
name LET binds is no callback.

(The issue's first row, a drawless LET that may answer a table, is already fixed on main.)

## Fix

`keepsDrawnNames` permits a bare name where a LET in the argument binds it at that place (`bindingScopes` /
`isBoundAt`), spelled as no built-in. An argument that calls LAMBDA keeps the old reading, since its names stand for a
callback's arguments.

## Tests

`tests/engine/test_letDrawnRangeError.ts`: a generated set of drawing LETs at every range-reading caller against the same
LET drawing nothing, each drawing once; the issue's rows; the error kept ahead of a later draw; the LAMBDA case as before.

## Left open

- A LET whose body calls LAMBDA (`COUNTIF(LET(x,RAND(),MAP({1},LAMBDA(v,v/0))),1)`) still answers 0.
- A binding name spelled as a built-in (`LET(rand,RAND(),rand/0)`) reads as before.
