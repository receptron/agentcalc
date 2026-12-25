# AGGREGATE binds a drawing LET argument once (part of #598)

## Problem

`AGGREGATE`'s reference form binds a drawing argument as `LET` would only when `isDrawnValue` and
`drawsOnlyAsWritten` (`src/engine/aggregateDrawnValues.ts`) accept it. A bare name fails both, so an argument
written as a `LET` (`AGGREGATE(9,4,A1:A2,LET(x,RAND(),x))`) was read as before and drew twice, unlike the same
argument bound by an outer `LET`.

## Rule

A drawing argument that is one `LET` call and nothing else is split (`letBoundParts.ts`) into its values and its
calculation, each with the names bound before it written as a number of the name's width. It is taken when:

- the whole text calls a draw (checked as before) and writes no union, which a binding probes apart;
- each value it binds writes no reference at all (only names `namesNoReference` permits outside a workbook
  function's arguments), so the name it binds is a value and never a reference;
- its calculation, the names read as values, passes the existing value check;
- every part, the names read as values, draws only through calls it writes.

A part is turned away, and the whole text with it, when a name the LET binds is written there called, as a sheet or
range start, or before its binding; when it writes a `LET` of its own; or when it is written empty. Names must be
distinct valid names, and the call within the count `LET` takes. The split is permitted only when the name scan reads
every call the draw scan reads (a call after `:`, `#`, `!`, `$` or an error literal turns it away) and no bound name is
left written after the substitution (`#N/A/x`); this refuses some safe texts, which read every argument as before.

An argument that draws nothing keeps the check on its whole text, so a `LET` there reads every argument as before.

## Scope

Only the `LET` row of #598. The other shapes listed there (`MAP`/`BYROW` callbacks, reference calls around a draw,
ranges in arithmetic, `SPARKLINE`, unions, LAMBDA calls, Database functions, empty arguments, deep nesting, samplers)
stay turned away. A `LET` binding a reference (`LET(x,A1:A2,x+RAND())`, `LET(x,A1,…)`) stays turned away too.

The comparison with an outer `LET` holds for `AGGREGATE`'s function and options written as numbers.

## Tests

- `tests/engine/test_aggregateDrawnValues.ts`: accepted and turned-away `LET` texts.
- `tests/engine/test_aggregateDrawnTables.ts`: answers and draws equal to the outer `LET` binding, for functions
  2, 3, 9 with options 4 and 6 and every argument shape there, and a workbook function inside the `LET`.
- Old against new `isDrawnValue` and `drawnPlaces` over generated texts: identical for every text not led by `LET`.
