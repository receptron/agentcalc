# Fix: an uncalled LAMBDA with an invalid parameter (#1015)

## Observed on main

On the passed-reference sheet (A11 blank):

- `=COUNT(LET(f,IF(TRUE,LAMBDA(rc,1),1),A11))` answers 1 and `=ISREF(...)` FALSE; with `zz` they answer 0 and TRUE.
  `LET(f,IF(TRUE,LAMBDA(rc,1),1),A11)` itself answers the blank A11, so LET accepts the binding. The in-place reader
  (`unionCalls.bindingOf`) keeps a chosen LAMBDA only when `parseLambda` succeeds; for the invalid one it evaluates the
  LAMBDA, gets an error, and gives up on writing the LET in place, so the reference is lost.
- `=LAMBDA([rc],1)` and `=ROWS(IF(TRUE,LAMBDA([rc],1),1))` answer `#NAME?`; `=LAMBDA(rc,1)` and the `[zz]` spelling
  answer `#CALC!`. The uncalled LAMBDA's handler checks whether a parameter is written as a cell reference without first
  taking an optional parameter out of its brackets.

## Which error

Excel records `#CALC!` for an uncalled `=LAMBDA(B1,x)`, a parameter written as a cell. The engine already answers so for
`rc`, `I1` and `ı1`. An optional parameter is the same name in brackets, so `[rc]` answers `#CALC!` too. A parameter that
is no name at all (`TRUE`, `[TRUE]`, `1`) stays `#NAME?`.

## Change

1. `lambdaParameters.ts`: `writtenParameterName`, the name out of an optional parameter's brackets; `parameterOf` uses it.
2. `let-lambda.ts`: the uncalled LAMBDA's handler asks whether that name is a cell reference.
3. `unionCalls.ts`: where a choice picks a LAMBDA with an invalid parameter, the name it binds has no text to write in.
   It stays in binding order as a probe LAMBDA. Each value bound after it, and the calculation, is written in twice,
   once leaving it out and once with the probe. The two must agree, or the LET is not read in place, as on main. Every
   LAMBDA bound to a name is written into the same places, so where the probe changes nothing the valid twin changes
   nothing either, and the LET reads exactly as with the twin. A LAMBDA that a call answers, rather than a choice,
   reads as on main.

A LET that binds such a LAMBDA directly stays refused (#1009). Files #1013 introduced are left alone apart from the
one-line handler in `let-lambda.ts`.

## Verification

- Differential grid: invalid LAMBDAs (name-spelled, optional, reference, union, sheet, drawing bodies, logical and
  reference parameters) and their valid twins, in IF, IFS, CHOOSE, IFERROR, a LET calculation and a drawn IF, bound by
  LET with many calculations (the name unused, used, called, rebound, shadowed), under COUNT, ISREF, SUM, ROWS,
  ERROR.TYPE, AGGREGATE, a distributed call and a range. Run on main and on the branch:
  - no formula holding only valid LAMBDAs changes;
  - every changed answer equals the branch's answer for the valid twin.
- `tests/engine/test_uncalledInvalidLambda.ts` keeps the generator and both properties.
