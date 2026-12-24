# fix: TRIMRANGE decides a range that draws once (part of #226)

## Problem

`=SUM(TRIMRANGE(IF(RAND()<2,SEQUENCE(3),1)))&"|"&RAND()` took two draws before the trailing `RAND()`, where the same
range bound by `LET` takes one. `trimRangeHandler` (`functions/reference-calls.ts`) first followed its range through
`referenceNamedBy`, which decides the choice (one draw), and then, finding no reference to trim, read the whole range
again as an array (a second draw). Every choosing call (`IF`, `IFS`, `CHOOSE`, `SWITCH`) whose deciding argument draws
took its draws twice, nested choices once more per level.

## Change

A range that may answer anew (`evaluatesAlike` false) is read through `argumentReading` (`chosenArgument.ts`), which
decides it once: a pick that is a reference is trimmed as before, and a pick that is a value is answered from the value
the decision already calculated. A range that draws nothing keeps main's path through `referenceNamedBy`.

## Left in #226

The other choice forms the issue lists (`IFERROR` / `IFNA` around a drawing table, choices reading cells as `TREND`'s
new x) and a choice whose deciding argument is itself an array (`IF(SEQUENCE(4)>RAND()*0,…)`) still calculate more
than the `LET` form.

## Verification

- `tests/engine/test_trimRangeDrawnOnce.ts`: drawing choices of each kind take the `LET` form's draws and answer; a
  reference a drawing choice picks is trimmed; a range that draws nothing reads as before; generated nested choices
  over arrays and ranges (seed printed, `TRIM_SEED` replays) take the `LET` form's draws, and where every leaf is an
  array, its answer. Red on main's source.
- Differential (scratch harness, two seeds): generated TRIMRANGE formulas, each measured beside the range bound by
  `LET`. No formula that matched the `LET` form on main differs from it on the branch.
