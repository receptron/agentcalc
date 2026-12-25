# AGGREGATE binds a drawing LET argument once (part of #598)

## Problem

`AGGREGATE`'s reference form binds a drawing argument as `LET` would only when `isDrawnValue` and
`drawsOnlyAsWritten` (`src/engine/aggregateDrawnValues.ts`) accept it. A bare name fails both, so an argument
written as a `LET` (`AGGREGATE(9,4,A1:A2,LET(x,RAND(),x))`) was read as before and drew twice, unlike the same
argument bound by an outer `LET`.

## Rule

A text that is one `LET` call and nothing else is split (`letBoundParts.ts`) into its values and its calculation,
each with the names bound before it written as a number of the name's width. The text is taken when it calls a draw
(checked on the whole text, as before) and every part passes the existing checks on its own. A part is turned away,
and the whole text with it, when a name the LET binds is written there called, as a sheet or range start, or before
its binding; when it writes a `LET` of its own; or when it is written empty. Names must be distinct valid names.

Each part is then a text the existing rule accepts with its names standing for values, so the LET answers only a
value and draws only through the calls it writes.

## Scope

Only the `LET` row of #598. The other shapes listed there (`MAP`/`BYROW` callbacks, reference calls around a draw,
ranges in arithmetic, `SPARKLINE`, unions, LAMBDA calls, Database functions, empty arguments, deep nesting, samplers)
stay turned away. A `LET` binding a range (`LET(x,A1:A2,x+RAND())`) stays turned away too.

## Tests

- `tests/engine/test_aggregateDrawnValues.ts`: accepted and turned-away `LET` texts.
- `tests/engine/test_aggregateDrawnTables.ts`: answers and draws equal to the outer `LET` binding, for functions
  2, 3, 9 with options 4 and 6 and every argument shape there, and a workbook function inside the `LET`.
- Old against new `isDrawnValue` and `drawnPlaces` over generated texts: identical for every text not led by `LET`.
