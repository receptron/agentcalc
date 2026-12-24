# fix: a ToolPak function refuses a logical after a drawing argument (part of #228)

## Problem

Before a call runs, `refusesLogicalAhead` (argumentReadAhead.ts) reads a ToolPak function's arguments left to right for
the first error or a logical in a place taking a number (`=EDATE(45000,TRUE)` is `#VALUE!`). It does not read ahead an
argument that draws (`readsAhead` asks `evaluatesAlike`), so the scan stops there, the logical behind it is never
seen, and the handler reads TRUE as 1: `=EDATE(ROWS(RANDARRAY(3)),TRUE)` answered 34 where the same argument bound by
`LET` answers `#VALUE!`. Codex's consult on #586 made this a prerequisite for counting unseeded `SAMPLE`, `RANDOM.DRAW`
and `LHS` as draws.

## Change

A drawing argument the call keeps for its own reading (`drawnArgumentKeys`: written once, no callback beside it) is
read ahead through the call's readers, which keep its value, so the scan goes on and the handler reads the same value:
one draw, and the refusal LET gives. A drawing argument the call does not keep is still not read ahead.

## Verification

- `tests/engine/test_toolpakLogicalAfterDraw.ts`: seven ToolPak calls × five drawing arguments against the `LET` form
  (answer and the draw a trailing `RAND()` takes); a logical ahead of the drawing argument refuses with no draw. Red on
  main's source.
