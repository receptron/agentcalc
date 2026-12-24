# fix: TRIMRANGE decides a range that draws once (part of #226)

## Problem

`=SUM(TRIMRANGE(IF(RAND()<2,SEQUENCE(3),1)))&"|"&RAND()` took two draws before the trailing `RAND()`, where the same
range bound by `LET` takes one. `trimRangeHandler` (`functions/reference-calls.ts`) first followed its range through
`referenceNamedBy`, which decides the choice (one draw), and then, finding no reference to trim, read the whole range
again as an array (a second draw). A choosing call (`IF`, `IFS`, `CHOOSE`, `SWITCH`) whose deciding argument draws and
whose pick is no reference took its draws twice; a pick that is a reference was already trimmed after one.

## Change

A range that may answer anew (`evaluatesAlike` false) is read through `argumentReading` (`chosenArgument.ts`), which
decides it once. What follows, by what it answers:

- a value it calculated while deciding: answered as that value (a decided error is that error, ahead of the modes);
- a reference: trimmed as before;
- a picked operand that can name no reference (no reference call, no `:`): calculated once, before the modes, as the
  range bound by `LET` is, and answered as that value;
- any other pick (one that may name a reference), or a choice left unsettled (it comes back whole): the whole range is
  read as before, the unpicked arguments included.

A range that draws nothing keeps main's path through `referenceNamedBy`.

## Left in #226

The other choice forms the issue lists (`IFERROR` / `IFNA` around a drawing table, choices reading cells as `TREND`'s
new x), a choice whose deciding argument is itself an array (`IF(SEQUENCE(4)>RAND()*0,…)`), a choice `argumentReading`
leaves unsettled (a deciding argument with a `:` or a `LET`, `IF(SUM(A1:A2)*0+RAND()<0.5,SEQUENCE(3),1)`), and a call
that draws without being counted as drawing (`SAMPLE` unseeded, a callback such as `MAP(…,RANDBETWEEN)`) still
calculate more than the `LET` form, as on main.

## Verification

- `tests/engine/test_trimRangeDrawnOnce.ts`: drawing choices of each kind take the `LET` form's draws and answer; a
  picked operand (`SAMPLE`, a `MAP` callback, over constants or ranges, a drawn value beside a drawing mode) takes the
  `LET` form's draws; a pick holding a `:` keeps main's order ahead of a drawing mode (pinned); a range decided
  to an error answers it ahead of a refused mode; a reference a drawing choice picks, through `LET` too, is trimmed; a
  range that draws nothing reads as before; generated nested choices over arrays, `RAND()` and ranges, with modes that
  draw (seed printed, `TRIM_SEED` replays), take the `LET` form's draws, and where every leaf is an array, its answer.
  Red on main's source.
- Differential (scratch harness, two seeds): generated TRIMRANGE formulas, each measured beside the range bound by
  `LET`. In that sample no formula that matched the `LET` form on main differs from it on the branch, and none that
  differed takes more draws than on main.
