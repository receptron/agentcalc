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

- "May a choice be called as this LAMBDA?" is `isChoosableLambda` (functionValues.ts): a valid LAMBDA, or one with an
  invalid parameter whose parameters are each spelled as a name (`rc`, `[I1]`) and whose body is a literal (number,
  TRUE/FALSE, one double-quoted text in either text form). The choice readers (`isCallableChoice`, `isCallableText`
  shared by `choosesCallables` and `decisionReader.namesFunction`, `answersAlikeWhenChosen`, `callableChoiceOf`) ask it.
  Calling the chosen one writes the direct call, `#NAME?` as `=LAMBDA(rc,1)(3)` is; its valid twin's call is the
  literal, so both are values no argument reaches.
  Anything else reads as no LAMBDA there, as on main. A reference, union or sheet body: the inliner turns an invalid
  call into `#NAME?` text at once where the twin's call keeps `(A1)`, so AGGREGATE, the union probe and missing-sheet
  handling read the two apart (review round 2, #1014). A parameter holding a sheet or union (`LAMBDA(Missing!A1,1)`):
  the sheet veto and the union probe scan the parameter text (review round 3). These are the permitted forms after a
  third finding on the choice rule, not patches per shape.
  `isFunctionValueText` stays valid-only for the information functions.
  Out of scope (#1015): the in-place LET reader and an uncalled LAMBDA's error already treat an invalid LAMBDA apart
  from its twin on main; a distributed call now answers as the chosen call written directly, so it shows them too.
- "Does LET accept this binding?" is `isAcceptedLetBinding` (nameBinding.ts): a valid name, bound to no LAMBDA with an
  invalid parameter. `let-lambda.ts`, `letDrawsHeld.ts` and `unionCalls.ts` all ask it, so the probe refuses exactly
  the LETs LET refuses and draws nothing for them.

The functions reading a LAMBDA argument themselves answer `#NAME?` for one with an invalid parameter
(`hasInvalidParameter`), as `functionArgument` does for every other LAMBDA-taking function.

Readers that need the parameters (`valueOnlyHelper.ts`, defined names, inlining) keep `parseLambda` and read an invalid
LAMBDA as on main.

## Verification

- Old and new engines over a generated grid of formulas (each invalid LAMBDA, literal and reference bodies, sheet and union parameters, among other
  choices, in IF, CHOOSE, nested distribution, LET, AGGREGATE, ROWS, CURVEFIT, DERIV.TEXT, TAYLOR, MAP and the union
  probe): every formula without an invalid LAMBDA answers and draws alike; every changed answer matches the formula
  with its literal-body invalid LAMBDAs renamed valid, except where one of them is the one called, a LET binds an
  invalid LAMBDA, or a function reads one, which is `#NAME?`.
- `tests/engine/test_invalidLambdaParameterReaders.ts` keeps the generator (invalid/twin pairs × other choices ×
  templates) and the property (chosen → `#NAME?`, unchosen or uncalled → as the twin).
