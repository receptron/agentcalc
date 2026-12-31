# fix: a call handed to a LAMBDA with an invalid parameter, and the readers that refuse one (#1009)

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

- "Is this choice called as an invalid LAMBDA?" is answered only where a call is written straight after IF or CHOOSE
  (`isWrittenCallChoice`, used by `choicesCalled` in functionValues.ts). There a choice may be a valid LAMBDA, a name,
  or `isChoosableLambda`: one with an invalid parameter whose parameters are each spelled as a name (`rc`, `[I1]`) and
  whose body is a literal (number, TRUE/FALSE, one double-quoted text in either text form). Calling the chosen one
  writes the direct call, `#NAME?` as `=LAMBDA(rc,1)(3)` is; an unchosen one changes nothing.
  Every other reader of a choice (`handedChoices`, so `choosesCallables` in LET, AGGREGATE, the catcher and held
  decisions; `decisionReader`; `callableChoiceOf`; `answersAlikeWhenChosen`; a bracketed choice called) keeps the
  valid-only `isCallableChoice` and reads as on main. This is the permitted form after findings on the choice rule in
  review rounds 2 and 4: widening those readers let LET decide one binding twice and AGGREGATE reread a choice, so the
  rule was narrowed to the call written after the choice instead of patched per reader.
  So `=LET(f,IF(FALSE,LAMBDA(rc,1),LAMBDA(q,q)),f(7))` still answers `#CALC!` as on main: this PR is part of #1009.
  A reference, union or sheet body, or a parameter holding a sheet or union, reads as no LAMBDA, as on main (#1014).
  Out of scope (#1015): an uncalled LAMBDA's error already treats an invalid LAMBDA apart from its twin on main.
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
  probe): every formula without an invalid LAMBDA answers and draws alike; every changed answer is one of: the formula
  with its invalid LAMBDAs renamed valid; a distributed call answering as main does for the call written into each
  choice; `#NAME?` for a LET binding an invalid LAMBDA (taking no draw) or a function reading one.
- `tests/engine/test_invalidLambdaParameterReaders.ts` keeps the generator (invalid/twin pairs × other choices ×
  templates) and the property (chosen → `#NAME?`, unchosen → as the call written in place and as the twin, no call written after
  the choice → as main).
