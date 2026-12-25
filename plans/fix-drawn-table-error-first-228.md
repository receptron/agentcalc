# fix: a drawn table answers its own error before a later range error (part of #228)

## Problem

A range argument that draws (`RANDARRAY(0)`, `IF(RAND()<2,RANDARRAY(0))`) is not evaluated ahead of its call, so a
later range place's error answered first and the table never drew: `SUMIF(RANDARRAY(0),1,#REF!)` and
`XLOOKUP(1,RANDARRAY(0),#REF!)` were `#REF!` with no draw, where the table bound by `LET` answers `#CALC!` after its draw.
OFFSET and ANCHORARRAY refused a drawn base that names no reference as `#VALUE!` without calculating it:
`OFFSET(RANDARRAY(0),0,0)` was `#VALUE!` with no draw, `#CALC!` bound by LET. This is the third prerequisite Codex set
for PR #586 (counting unseeded SAMPLE, RANDOM.DRAW and LHS as draws).

## Decision (Codex design consult on #228, issuecomment-8058742994)

- What is read (`drawnTable.ts` `isDrawnTable`), stated as what is permitted: a text that calls a drawing function,
  hands none to a helper by name, writes no error (a reference call rewritten ahead leaves one), and writes no cell,
  range, sheet or defined name and calls no INDIRECT, LET or LAMBDA (`drawnChoiceText.ts` `answersNoReference`). Nothing
  in it can be a reference, so its whole value, calculated once, is all a reader takes from it; a choice in it is
  decided by that one calculation. Any other drawing argument keeps main's reading, rejecting some that would be safe
  (`IF(RAND()<2,A1:A2)`), on purpose: a text writing a reference may pick one lazily
  (`OFFSET(XLOOKUP(1,A1:A3,B1:B3,RAND()),0,0)`), and reading a choice through `argumentReading` drew it twice when its
  decision was left unreached (Codex round 1).
- Range places (`rangeArguments.ts`): `errorAtRangeArgument` takes a deferred reading. A range place before the first
  range error whose argument is a calculation the call is left to read (not decided ahead, no reference, union or
  error written, known sheets only) and a drawn table is read only when that later error exists, since the call is
  then never run. The arguments before the error are then read in written order, each deferred one and each argument
  read as one value, and the first error answers, else the later one; later deferred ones are not read. With no later
  range error nothing changes.
- A later whole OFFSET (three to five arguments) or ANCHORARRAY over a drawn table names no reference whatever it draws
  (`referenceCalls.ts` `failsSurely`), so it is an error position too, read after the arguments before it. A call with
  any argument handing a draw by name defers nothing, as reading ahead would take that draw out of written order.
- OFFSET's and ANCHORARRAY's base (`chosenArgument.ts` `baseNamedBy`): a drawn table is calculated once and answers the
  error its value is, else `#VALUE!`; any other base is read by `referenceNamedBy` as before. The handlers and
  `calledReference` read the base through it. The resolution ahead of evaluation leaves an OFFSET whose base is a drawn
  table to its handler (`referenceCalls.ts` `drawsOffsetBase`).

## Out of scope

- A later range error found only by calculating (`SUMIF(RANDARRAY(2),1,IF(RAND()<2,1/0))` is 0, `#DIV/0!` bound by
  LET): #690.
- A drawing argument that writes a cell or range (`SUMIF(IF(SUM(A1:A2)*0+RAND()<0.5,NA(),RANDARRAY(0)),1,#REF!)`): #698.
- Seeded and unseeded SAMPLE, RANDOM.DRAW and LHS keep main's reading (decided ahead); #586 changes that.

## Verification

- `tests/engine/test_drawnTableErrorFirst.ts`: each drawn table in SUMIF, XLOOKUP, OFFSET, ANCHORARRAY, SUM(OFFSET) and
  SUMIF(OFFSET) beside its LET form (answer and draws); written-order rows, one telling which draw the key takes;
  permitted forms beside LET; forms left to main's reading (a lazy pick's reference identity included); controls with
  no later error; seeded controls, with a trailing RANDBETWEEN showing they take nothing from the cell's stream.
