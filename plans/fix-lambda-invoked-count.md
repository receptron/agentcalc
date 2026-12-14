# fix: a LAMBDA with more parameters than LAMBDA takes is #VALUE! wherever it is written (#21)

## Problem

LAMBDA was registered with at most 254 arguments, so `=LAMBDA(v_1, …, v_254, v_1)` written alone was refused by the
registry's count check (`#ERROR!`). But a LAMBDA called where it is written, `=LAMBDA(…)(…)`, or through a name, is
inlined into its body as text (`nameBinding.ts`). The array helpers (MAP, BYROW, …) and the symbolic functions
(DERIV.TEXT, …) read it without evaluating it. None of those paths went through the registry, so they answered.

## Fix

Excel documents the rule: LAMBDA takes 253 parameters, and one written with more is `#VALUE!`. The engine now
applies that rule in one place for every form:

- `LAMBDA_MOST_PARAMETERS` and the pure `exceedsLambdaParameters` (`lambdaParameters.ts`) hold the limit.
- `parseLambda` does not read such a LAMBDA as one. Every reader that wants a LAMBDA (named bindings, the array
  helpers through `functionArgument`, CURVEFIT, the symbolic functions) therefore finds none and answers `#VALUE!`
  through its existing path.
- `inlineLambdaCalls` writes `#VALUE!` for such a LAMBDA's call, as it does for a wrong argument count, so the
  answer is an error that IFERROR catches and TYPE reports, not a function value.
- LAMBDA's handler answers `#VALUE!` for such a LAMBDA written alone. LAMBDA no longer has a registered maximum, so
  every count over the limit gets the same answer rather than the registry's `#ERROR!` from 255 arguments on.
- The count is checked before the parameter names: `hasInvalidParameter` is false for such a LAMBDA, so
  `LAMBDA(B1, …254 parameters…)` is `#VALUE!` rather than `#NAME?` in a call and `#CALC!` alone.

## Verification

- Tests (`tests/engine/test_lambdaArgumentCount.ts`), with the limit written as 253 rather than read from the code:
  - At 254 and 255 parameters, with optional, required and invalid names, every form is `#VALUE!`. The forms are:
    alone, called with one or every argument, through LET, inside arithmetic, given to MAP or BYROW, and read by
    DERIV.TEXT or CURVEFIT.
  - IFERROR catches it and TYPE reports it.
  - At 253, every form answers as before.
- A probe over the same forms, kinds and counts against main differs only above the limit.
- Mutations: each guard removed, and the limit moved to 252 or 254, turns a test red.
