# fix: a call handed to an invalid-parameter LAMBDA whose body is a constant calculation (#1014)

## Problem

#1013 lets a call written straight after IF or CHOOSE hand itself to a LAMBDA whose parameter is no valid name
(`rc`, `I1`, `ı1`) only when that LAMBDA's body is a literal. Any other body reads as on main, so an unchosen one still
cancels the chosen call: `=IF(FALSE,LAMBDA(rc,1+2),ABS)(-5)` answers `#CALC!` where ABS would answer 5.

The inliner writes an invalid call as `#NAME?` straight away (`nameBinding.ts` `inlinedStep`), while the valid twin's
call keeps its body's shape. Where that shape holds a reference, a union or a sheet (`A1`, `(A1,B1)`, `Missing!A1`), or
is the argument itself (`rc`), AGGREGATE's value places, the union probe and missing-sheet handling read the two apart
even where the invalid arm is never chosen.

## Rule

Extend `isChoosableLambda` (functionValues.ts) by one permitted form, and nothing else: `isConstantCalculation`
(operatorLambdaBody.ts), a body that is a calculation of value operators alone over literals, naming no parameter, where
another choice of the same IF or CHOOSE is a function's name no LET or LAMBDA around it binds.

- The body is read once as a stream of tokens, and only these are permitted: a number, a double-quoted text closed as
  the evaluator closes one (a doubled quote in the formula reaches it as an escaped quote), TRUE or FALSE, a value
  operator (`+ - * / ^ & = <> < > <= >=`, the longest read first) and a space. Anything else, a parameter, a
  backslash outside a text, an unclosed text, a bracket or a percent among them, refuses the body. A percent is written
  as a bracketed division before readers see it, so its twin's call would sit deeper than `(body)` (review round 7).
- The tokens form one well-formed calculation, with no two operands side by side. A space between operands intersects.

- Another choice is a function's name nothing binds there (`ABS`, `SUM`). Its call stays written as `NAME(...)`, a
  bracket as deep as the twin's `(constant)`, so the formula's deepest bracket is the same with `#NAME?` in the
  constant's place, and readers capping bracket depth read the two alike. Beside a reference, an empty choice, a value,
  a LAMBDA (whose call can be written as a bare error) or a name a LET or LAMBDA binds, the constant reads as on main
  (review round 7). The rule reads only the call site's own text, so a reader evaluating any part of the formula holding
  the call decides alike.

The twin's call is then that constant, bracketed once as a literal body's is, whatever the call writes: no reference,
union, sheet, call or draw. Where the constant arm is chosen it answers as main's literal body does in the same place.

## Left out: a body naming a parameter (`rc*2`)

Review rounds 1 to 6 tried to admit a body naming a parameter where the call writes literals. Round 6 showed it cannot
be made safe locally: the twin's call writes each argument bracketed into a bracketed body, one level deeper than any
other arm, so under enough surrounding brackets a reader capping bracket depth (AGGREGATE's reading of drawing
arguments) reads the twin's arm apart from `#NAME?`. A gate on the formula's depth is no fix, since a reader evaluates a
fragment shallower than the formula around it and decides otherwise at the gate's edge. Such a body reads as on main.
The issue's three examples therefore stay `#CALC!`, and this PR is part of #1014. Fixing them needs the inliner to keep
the body's shape for an invalid call until it is chosen.

## Verification

- Generated grid: invalid LAMBDAs (literal and constant bodies, bodies naming a parameter, and bodies the rule refuses)
  beside other choices, including ones that ignore the argument (`LAMBDA(q,1)`, `LAMBDA(q,RAND())`, `LAMBDA(q,A1)`), in
  IF, CHOOSE, nested choices, AGGREGATE, ROWS, ISREF, COUNT, LET, the union probe, IFERROR, MAP and a LAMBDA handed the
  choice, with arguments of numbers, cells, unions, ranges, missing sheets and draws. Each formula is run on this branch
  and on main. Every formula answers and draws as on main, or, where it changed, as the valid twin on main while the
  invalid arm is unchosen and as main with the arm's call written as `#NAME?` where it is chosen. A chosen call with the
  wrong number of arguments answers `#NAME?`, as the direct call does on main.
- A depth sweep runs constant and parameter bodies under nested brackets on both sides.
- `tests/engine/test_invalidLambdaParameterReaders.ts` keeps that generator and property for constant bodies, at
  surrounding depths around the readers' cap, and pins main's answers for bodies naming a parameter.
  `tests/engine/test_operatorLambdaBody.ts` checks the predicate in both directions.
