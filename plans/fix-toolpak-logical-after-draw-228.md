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
one draw, and the refusal LET gives. A drawing argument the call does not keep is still not read ahead, nor is a
computed array in a place taking an array (so `XIRR`'s logical guess after a computed array is still not refused, a
gap that predates this). The claims are per scalar call: a call lifted over an array is several calls.

The draw is taken even where the handler would have failed on an earlier value (`COUPNUM(45000,46000,3,RAND())`):
LET binds it, and Excel evaluates every argument of a non-lazy function before calling it (settled with Codex).

## Verification

- `tests/engine/test_toolpakLogicalAfterDraw.ts`: ToolPak calls × drawing arguments against the `LET` form (answer
  and the draw a trailing `RAND()` takes), including calls whose handler fails on an earlier value; a logical ahead of
  the drawing argument refuses with no draw. Red on main's source.
