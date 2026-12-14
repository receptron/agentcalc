# fix: a LAMBDA with more parameters than LAMBDA takes is #VALUE! in every form (#21)

## Problem

LAMBDA was registered with at most 254 arguments, so `=LAMBDA(v_1, …, v_254, v_1)` written alone was refused by the
registry's count check (`#ERROR!`). But a LAMBDA called where it is written, `=LAMBDA(…)(…)`, or through a name, is
inlined into its body as text (`nameBinding.ts`). The array helpers (MAP, BYROW, …) and the symbolic functions
(DERIV.TEXT, …) read it without evaluating it. None of those paths went through the registry, so they answered.

## Fix

Excel documents the rule: LAMBDA takes 253 parameters, and one written with more is `#VALUE!`.

- `LAMBDA_MOST_PARAMETERS` and the pure `exceedsLambdaParameters` (`lambdaParameters.ts`) hold the limit.
- `parseLambda` still reads such a LAMBDA as a LAMBDA, so the IF and CHOOSE choice and function-value classifiers
  answer as on main. The places that call or read it answer `#VALUE!`:
  - `inlinedCall`, through which every call is inlined (in place, LET or LAMBDA names, defined names, the choices
    IF and CHOOSE distribute a call to);
  - `functionArgument`, which reads the array helpers' LAMBDA and CURVEFIT's;
  - `parsedLambda`, the symbolic functions' reader.
- The registry gets `beyondMostArguments`: what a call with more arguments than `maxArgs` answers instead of being
  refused. LAMBDA keeps `maxArgs` 254 (what `describeFunction` reports) and sets it to `#VALUE!`, so LAMBDA alone
  answers `#VALUE!` at every count over the limit.
- The count is checked before the parameter names. `hasInvalidParameter` is false for such a LAMBDA, and the
  in-place call writes `#VALUE!` rather than `#NAME?`.

## Scope

A LAMBDA with a parameter that is not a valid name, in an IF or CHOOSE choice, keeps a call from being distributed
over the choices (`#CALC!`). That is so on main at any count, and is left as it is.

## Verification

- Tests (`tests/engine/test_lambdaArgumentCount.ts`), with the limit written as 253 rather than read from the code:
  - At 254 and 255 parameters, with optional, required and invalid names, every form is `#VALUE!`.
  - IF and CHOOSE choices: chosen is `#VALUE!`, unchosen answers the other choice.
  - IFERROR catches it and TYPE reports it.
  - At 253, every form answers as before.
- `test_describeFunction.ts` pins LAMBDA's `maxArgs` at 254, and checks that past its maximum a function answers its
  `beyondMostArguments` or is refused.
- A probe over the same forms, naming kinds and counts against main differs only above the limit.
- Mutations: each guard removed, the registry field or its evaluator check removed, and the limit moved to 252 or
  254: each turns a test red.
