# fix: a call handed to an invalid-parameter LAMBDA whose body is a calculation of operators (#1014)

## Problem

#1013 lets a call written straight after IF or CHOOSE hand itself to a LAMBDA whose parameter is no valid name
(`rc`, `I1`, `ı1`) only when that LAMBDA's body is a literal. Any other body reads as on main, so an unchosen one still
cancels the chosen call: `=IF(FALSE,LAMBDA(rc,rc*2),ABS)(-5)` answers `#CALC!` where ABS would answer 5.

The inliner writes an invalid call as `#NAME?` straight away (`nameBinding.ts` `inlinedStep`), while the valid twin's
call keeps its body's shape. Where that shape holds a reference, a union or a sheet (`A1`, `(A1,B1)`, `Missing!A1`), or
is the argument itself (`rc`), AGGREGATE's value places, the union probe and missing-sheet handling read the two apart
even where the invalid arm is never chosen.

## Rule

Extend `isChoosableLambda` (functionValues.ts) by one permitted body form, and nothing else:
`isOperatorBody` (operatorLambdaBody.ts), a calculation of value operators alone over literals and the LAMBDA's own
parameters (`rc*2`, `-rc`, `rc&"x"`, `rc>0`, `1+2`):

- each piece is a number, a double-quoted text, TRUE or FALSE, one of the parameters, a value operator, a bracket or a
  space; no backslash;
- the pieces read as one well-formed calculation, two operands never side by side;
- a body naming a parameter has a value operator outside its brackets other than a sign `+`, so the argument is never
  the answer itself.

The twin's call of such a body is a value holding no reference, union, sheet, call, draw or name of its own, so the
unchosen `#NAME?` reads as the twin's call does. Every other body (a reference, union, sheet, call, array, a bare
parameter) reads as on main, so the issue's three examples stay `#CALC!`: this PR is part of #1014. Fixing those needs
the inliner to keep the body's shape for an invalid call until it is chosen, which this PR does not do.

## Verification

- Generated grid: invalid LAMBDAs (each operator form, `I1`, `ı1`, optional and two-parameter ones, and bodies the rule
  refuses) beside other choices, in IF, CHOOSE, nested choices, AGGREGATE, ROWS, ISREF, COUNT, LET, the union probe,
  IFERROR, MAP and a LAMBDA handed the choice, with arguments of numbers, cells, unions, ranges, missing sheets and draws.
  Each formula is run on this branch and on main: an unchosen invalid arm answers and draws as the valid twin on main;
  a chosen one as main with the arm's call written as `#NAME?`; a body the rule refuses as main.
- `tests/engine/test_invalidLambdaParameterReaders.ts` keeps that generator and property for the operator bodies.
