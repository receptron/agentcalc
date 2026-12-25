# fix: a drawn table answers its own error before a later range error (part of #228)

## Problem

A range argument that draws (`RANDARRAY(0)`, `IF(RAND()<2,RANDARRAY(0))`) is not evaluated ahead of its call, so a
later range place's error answered first and the table never drew: `SUMIF(RANDARRAY(0),1,#REF!)` and
`XLOOKUP(1,RANDARRAY(0),#REF!)` were `#REF!` with no draw, where the table bound by `LET` answers `#CALC!` after its draw.
OFFSET and ANCHORARRAY refused a drawn base that names no reference as `#VALUE!` without calculating it:
`OFFSET(RANDARRAY(0),0,0)` was `#VALUE!` with no draw, `#CALC!` bound by LET. This is the third prerequisite Codex set
for PR #586 (counting unseeded SAMPLE, RANDOM.DRAW and LHS as draws).

## Decision (Codex design consult on #228, issuecomment-8058742994)

- What is read (`referenceCalls.ts` `drawnArgumentRead`): a drawing argument that names no reference is a drawn table,
  read for the error its whole value is; one whole choosing call that draws (IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH) is
  read through its choices, each decided once (`argumentReading`), and is an error only where it answers one; a whole
  OFFSET is read as its base is. Any other drawing argument (an INDEX, INDIRECT or LET that draws) keeps main's reading.
- Range places (`rangeArguments.ts`): `errorAtRangeArgument` takes a deferred reading. A range place before the first
  range error whose argument is a calculation the call is left to read (not decided ahead, no reference, union or
  error written, known sheets only) and that `drawnArgumentRead` reads is read only when that later error exists, since
  the call is then never run. The arguments before the error are then read in written order, each deferred one and
  each argument read as one value, and the first error answers, else the later one; later deferred ones are not read.
  With no later range error nothing changes.
- OFFSET's and ANCHORARRAY's base (`chosenArgument.ts` `baseNamedBy`): a base `drawnArgumentRead` reads is read once;
  one naming no reference answers the error its value is, else `#VALUE!`. The handlers and `calledReference` read the
  base through it. The resolution ahead of evaluation leaves an OFFSET whose base draws and names no reference to its
  handler (`referenceCalls.ts` `drawsOffsetBase`).

## Out of scope

- A later range error found only by calculating (`SUMIF(RANDARRAY(2),1,IF(RAND()<2,1/0))` is 0, `#DIV/0!` bound by
  LET): #690.
- Seeded and unseeded SAMPLE, RANDOM.DRAW and LHS keep main's reading (decided ahead); #586 changes that.

## Verification

- `tests/engine/test_drawnTableErrorFirst.ts`: each drawn table in SUMIF, XLOOKUP, OFFSET, ANCHORARRAY, SUM(OFFSET) and
  SUMIF(OFFSET) beside its LET form (answer and draws); written-order rows; controls with no later error; seeded
  controls as on main.
