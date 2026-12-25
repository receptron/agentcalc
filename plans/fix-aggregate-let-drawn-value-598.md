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

The split is permitted only for a `LET` written in a narrow grammar, and every other text reads every argument as
before (this refuses some safe texts, by choice):

- each part is read by one fixed token scan: spaces, string literals, numbers, ASCII names, operators, brackets,
  braces, `,` and `;`. Anything else (`:`, `#`, `!`, `$`, `%`, an error literal, a non-ASCII letter) or a number run
  into a name or number after it (`1A1`, `.A2`, `1LAMBDA(`) refuses the split;
- every name token is a name the `LET` binds, written bare after its binding, a built-in function called with its
  bracket right after it (not `LET`), or `TRUE`/`FALSE`: no reference, no workbook function, no callback by name;
- the names are distinct valid ASCII names, no part is empty, and the call is within the count `LET` takes.

A bound value calling a built-in whose name is shaped as a cell (`LET(x,LOG10(1),x+RAND())`) fails the existing
no-reference check on bound values and reads every argument as before; this is kept conservative.

The grammar applies to an argument as the evaluator hands it to `AGGREGATE`, after it rewrites `x%` as `(x/100)`,
`x#` as `ANCHORARRAY(x)` and an immediately called `(LAMBDA(v,v))(x)` as `((x))`; such a `LET` is bound as an outer
`LET` binds it.

An argument that writes no draw keeps the check on its whole text, so a `LET` there reads every argument as before.
A `LET` writing a draw it may not reach (`LET(x,1,IF(TRUE,x,RAND()))`) is bound once like any other argument that
writes one.

## Scope

Only the `LET` row of #598. The other shapes listed there (`MAP`/`BYROW` callbacks, calls answering a reference
around a draw (`INDEX` over values is a value),
ranges in arithmetic, `SPARKLINE`, unions, LAMBDA calls, Database functions, empty arguments, deep nesting, samplers)
stay turned away. A `LET` binding a reference (`LET(x,A1:A2,x+RAND())`, `LET(x,A1,…)`) stays turned away too.

The comparison with an outer `LET` holds for `AGGREGATE`'s function and options written as numbers.

## Tests

- `tests/engine/test_aggregateDrawnValues.ts`: accepted and turned-away `LET` texts.
- `tests/engine/test_aggregateDrawnTables.ts`: answers and draws equal to the outer `LET` binding, for functions
  2, 3, 9 with options 4 and 6 and every argument shape there; texts outside the grammar (a workbook function,
  a callback, a sampler, a call or name after an error, range or spill sign) pinned at main's answers and draws.
- Old against new `isDrawnValue` and `drawnPlaces` over generated texts: identical for every text not led by `LET`.
