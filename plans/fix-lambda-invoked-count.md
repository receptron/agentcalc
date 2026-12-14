# fix: an immediately invoked LAMBDA is held to LAMBDA's argument count (#21)

## Problem

LAMBDA is registered with at most 254 arguments (253 parameters and the calculation, Excel's limit). Written alone,
`=LAMBDA(v_1, …, v_254, v_1)` is refused with the count message (`#ERROR!`). But a LAMBDA called where it is written,
`=LAMBDA(…)(…)`, or through a name, `=LET(f, LAMBDA(…), f(…))`, is inlined into its body as text
(`nameBinding.ts`), so the registry's count check never sees it and the call answers.

## Fix

The limit is one constant, `LAMBDA_MOST_ARGUMENTS` in `lambdaParameters.ts`, which LAMBDA's registration uses as
well. `exceedsLambdaArguments` (pure) says whether a LAMBDA's parameters and calculation exceed it. Every place that
reads a written LAMBDA to call it or use it as a model now answers, for such a LAMBDA, what the LAMBDA written alone
answers: the evaluator's count error.

- `inlinedCall` (`nameBinding.ts`) inlines every call: written in place, bound by LET or LAMBDA, or a defined name.
  For such a LAMBDA it leaves the LAMBDA uncalled.
- `functionArgument` (`let-lambda.ts`) reads MAP's, BYROW's, BYCOL's, REDUCE's, SCAN's and MAKEARRAY's LAMBDA.
  Optional parameters let a LAMBDA over the limit be called with fewer arguments there.
- DERIV.TEXT, INTEG.TEXT and TAYLOR read their LAMBDA's body as an expression without calling it. They answer the
  LAMBDA's own count error through `overLimitLambda`. CURVEFIT calls its model through `functionArgument`, so it is
  covered there.

## Verification

- Tests: a 254-parameter LAMBDA answers what the LAMBDA alone answers when it is invoked, named, wrapped in IFERROR,
  given to MAP, BYROW or REDUCE (with optional parameters), or used as a DERIV.TEXT or CURVEFIT model. At 253
  parameters, it is read as before. Unit tests on `exceedsLambdaArguments` cover the boundary.
- Mutations: removing any one of the guards, or not counting the calculation, turns a test red.
