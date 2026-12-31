# fix: a LAMBDA with an invalid parameter is still a LAMBDA to every reader (#1009)

## Problem

`parseLambda` answers null for a LAMBDA whose parameter is no valid name (`rc`, `I1`, `ı1`), so readers that asked it
"is this a LAMBDA?" read such a LAMBDA as something else:

- a call handed over IF's or CHOOSE's choices (`functionValues.ts`) found no callable choice and answered `#CALC!`,
  even where the chosen branch is valid: `=IF(FALSE,LAMBDA(rc,1),ABS)(-5)`;
- LET's binding of such a choice (`choosesCallables`, `answersAlikeWhenChosen`) and AGGREGATE's (`callableChoiceOf`)
  took the non-callable path, drawing or reading otherwise than for a valid LAMBDA;
- the union probe (`unionCalls.ts`) and the leading-draw hold (`letDrawsHeld.ts`) checked only LET's names, so they
  drew for a LET that LET itself refuses (`#NAME?`, `let-lambda.ts`);
- CURVEFIT and DERIV.TEXT / INTEG.TEXT / TAYLOR fell back to a model name or `#VALUE!`.

## Rule

Two questions, each answered in one place:

- "Is this a LAMBDA?" is `writtenLambda` (the shape, whatever the parameters are named). The choice readers use it, so
  an invalid LAMBDA is a callable choice; calling it writes the direct call, which is `#NAME?` as `=LAMBDA(rc,1)(3)` is.
  `isCallableText` (functionValues.ts) is that question for a choice, shared by `choosesCallables` and the drawn-decision
  reader (`decisionReader.namesFunction`), so a choice holding one is held, or not, as one holding a valid LAMBDA is.
  `isFunctionValueText` stays valid-only for the information functions.
- "Does LET accept this binding?" is `isAcceptedLetBinding` (nameBinding.ts): a valid name, bound to no LAMBDA with an
  invalid parameter. `let-lambda.ts`, `letDrawsHeld.ts` and `unionCalls.ts` all ask it, so the probe refuses exactly
  the LETs LET refuses and draws nothing for them.

The functions reading a LAMBDA argument themselves answer `#NAME?` for one with an invalid parameter
(`hasInvalidParameter`), as `functionArgument` does for every other LAMBDA-taking function.

Readers that need the parameters (`valueOnlyHelper.ts`, defined names, inlining) keep `parseLambda` and read an invalid
LAMBDA as on main.

## Verification

- Old and new engines over a generated grid of formulas (each invalid LAMBDA and its valid twin among other choices,
  in IF, CHOOSE, LET, AGGREGATE, CURVEFIT, DERIV.TEXT, TAYLOR, MAP and the union probe): every formula without an
  invalid LAMBDA answers and draws alike; every changed answer matches the valid twin's except where the invalid
  LAMBDA is the one called, bound by LET or read by a function, which is `#NAME?`.
- `tests/engine/test_invalidLambdaParameterReaders.ts` keeps the generator (invalid/twin pairs × other choices ×
  templates) and the property (chosen → `#NAME?`, unchosen or uncalled → as the twin).
