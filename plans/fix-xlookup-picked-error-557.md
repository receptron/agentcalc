# fix: an aggregate reading XLOOKUP answers the error its lookup array calculates to (#557)

## Problem

An aggregate reading a whole XLOOKUP resolves it to the argument it picks (`xlookupChosenArgument`). When the lookup
array is a calculation that fails (`SEQUENCE(-1)`, `NA()`, `1/0`), the search finds nothing and the picker returns
if_not_found, so `=SUM(XLOOKUP(1,SEQUENCE(-1),B1,9))` answered 9 while `=XLOOKUP(1,SEQUENCE(-1),B1,9)` answers
`#VALUE!`. The issue first expected 9 everywhere; a Codex consult settled that the error is right: if_not_found applies
to a search that completes without a match, and a lookup array that fails to calculate is no search. Every other
deciding argument of the choosing functions already agreed between the whole call and the picked one.

## Change

- `xlookupSearchShaped` returns the lookup array's shape along with the search result; `xlookupSearch` keeps its
  answer.
- `notFoundArgument` picks if_not_found only when the lookup array is not a calculation that fails
  (`calculatesToError`): a one-cell shape, no reference, and evaluating to an error. A lookup array of more cells is
  never an error value, so it is not calculated again.

## Scope

A lookup array that is a reference, or a table holding an error among other values, still falls back to
if_not_found, as the whole call does.

## Tests

tests/engine/test_xlookupPickedError.ts: for each failing lookup array (drawn, deterministic, written error, choice),
SUM, AVERAGE, MAX, COUNT and LET answer the error the call alone answers; references and tables still fall back; and
picking if_not_found calculates the lookup array no more often than answering the whole call.
