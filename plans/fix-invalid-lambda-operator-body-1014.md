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

Extend `isChoosableLambda` (functionValues.ts) by one permitted form, and nothing else: `isOperatorCall`
(operatorLambdaBody.ts), a call that, written in, is a calculation of value operators alone over literals.

- The body is read once as a stream of tokens, and only these are permitted: a number, a double-quoted text closed as
  the evaluator closes one (a doubled quote in the formula reaches it as an escaped quote), TRUE or FALSE, one of the
  parameters, a value operator (`+ - * / ^ & = <> < > <= >= %`, the longest read first), a bracket and a space.
  Anything else, a backslash outside a text or an unclosed text among them, refuses the call.
- The tokens form one well-formed calculation, with no two operands side by side. A space between operands intersects.
- A body naming a parameter has a value operator outside the brackets that wrap it whole, other than a sign `+`. Every
  argument the call writes is signs and one literal, unbracketed (`-5`, `"t"`). Any other argument (a cell, union, range,
  sheet, draw, call, or a bracketed literal) would be written into the twin's arm in the parameter's place, or is left
  to read as on main. There AGGREGATE, ISREF and LET read it where `#NAME?` holds nothing (review round 1).
- An optional parameter the call leaves out is filled with the engine's omission marker in the twin's call. That marker
  holds no reference, union, sheet or draw either.
- The call's arguments are checked lazily, at most once per call site, however many choices ask.
- A body naming no parameter (`1+2`, `"a"&"b"`) is permitted whatever the call writes.

So the twin's call is a constant calculation with no reference, union, sheet, call or draw. The unchosen `#NAME?` reads
as the twin's call does. Every other body or call (a reference, union, sheet or call body, a bare parameter, or an
operator body called with anything but literals) reads as on main. The issue's three examples therefore stay `#CALC!`,
and this PR is part of #1014. Fixing them needs the inliner to keep the body's shape for an invalid call until it is
chosen, and this PR does not do that.

## Verification

- Generated grid: invalid LAMBDAs (each operator form, `I1`, `ı1`, optional and two-parameter ones, and bodies the rule
  refuses) beside other choices, including ones that ignore the argument (`LAMBDA(q,1)`, `LAMBDA(q,RAND())`, `LAMBDA(q,A1)`), in IF, CHOOSE, nested choices, AGGREGATE, ROWS, ISREF, COUNT, LET, the union probe,
  IFERROR, MAP and a LAMBDA handed the choice, with arguments of numbers, cells, unions, ranges, missing sheets and draws.
  Each formula is run on this branch and on main. Every formula answers and draws as on main, or, where it changed,
  as the valid twin on main while the invalid arm is unchosen and as main with the arm's call written as `#NAME?` where
  it is chosen. A chosen call with the wrong number of arguments answers `#NAME?`, as the direct call does on main.
- `tests/engine/test_invalidLambdaParameterReaders.ts` keeps that generator and property for the operator bodies called with literals, and pins main's answers where they are called with anything else. `tests/engine/test_operatorLambdaBody.ts` checks the predicate in both directions.
