# fix: an aggregate reading XLOOKUP answers the error its lookup array calculates to (#557)

## Problem

An aggregate reading a whole XLOOKUP resolves it to the argument it picks (`xlookupChosenArgument`). When the lookup
array is a calculation that fails (`SEQUENCE(-1)`, `NA()`, `1/0`), the search finds nothing and the picker returns
if_not_found, so `=SUM(XLOOKUP(1,SEQUENCE(-1),B1,9))` answered 9 while `=XLOOKUP(1,SEQUENCE(-1),B1,9)` answers
`#VALUE!`. The issue first expected 9 everywhere; a Codex consult settled that the error is right: if_not_found applies
to a search that completes without a match, and a lookup array that fails to calculate is no search. Every other
deciding argument of the choosing functions already agreed between the whole call and the picked one.

## Change

- `xlookupChosenArgument` picks through `pickedArgument`, over `readingOnce(context)`: each reader the search and the
  check use (evaluation, range values, grids, called tables) is read once per text within one pick.
- Before either pick (if_not_found on a miss, the found reference on a hit, exact or approximate), `calculatesToError`
  refuses the pick when the lookup array is one value that is an error and fails as a lookup array
  (`failsAsLookupArray`, lookupArrayError.ts): it names no reference, or the reference it names is a written error with
  the same code (`IF(TRUE,#N/A)`). The whole call then answers.
- The lookup array's one value is read as the search read its cells; a calculation whose cells the range reader drops
  is evaluated. An array of more than one cell returns at once, by the shape the search read.
- A formula error raised while picking makes the picker answer no pick (`pickedOrNone`); any other failure propagates.

## Scope

- A lookup array that is a reference (even one holding an error), or a table holding an error among other values,
  still picks, as the whole call does.
- Accepted cost: on the error path only, finding the reference a choice names may decide the choice once more per
  pick. Main answered the wrong value there.

## Tests

tests/engine/test_xlookupPickedError.ts: for each failing lookup array (drawn, deterministic, written error, choices
deciding on an error, an INDEX past the end), SUM, AVERAGE, MAX, COUNT and LET answer the error the call alone answers
in exact mode with if_not_found, and a subset in approximate mode with and without it; references and tables still pick; `failsAsLookupArray`
in both directions; and direct picker tests over a stub context: the if_not_found text for tables in both orientations
and for an error cell, with one read per reader.
