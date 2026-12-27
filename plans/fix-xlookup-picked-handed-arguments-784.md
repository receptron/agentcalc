# fix: XLOOKUP's pick searches the arguments the evaluator hands the call (#667, #784, #592)

## Problem

An aggregate reading XLOOKUP whole (`SUM(XLOOKUP(…))`) asks XLOOKUP's picker (`xlookupChosenArgument`) for the cell it
finds. The call alone is handed its arguments by the evaluator (`answeredReferences.ts` `argumentsAsReferences`), which
writes an argument answering an empty cell as that cell: `IFNA(A4,0)`, `IF(A1=1,A4)`, `LET(x,A4,x)`,
`IFERROR(INDEX(A1:A4,4),0)` reach XLOOKUP's handler as `A4`, and a blank sorts after every value. The picker was given
the arguments as written and read them itself, from their text, so it searched the value 0 and the aggregate answered
if_not_found where the call alone found the blank. #780 tried to widen the picker's own text reading; each round found
another case where that reading and the evaluator's differed (a catcher over an error cell, a missing-sheet branch, the
order spills were laid out in).

## Change

The picker no longer reconstructs the evaluator's decision; it is handed the same one.

- `registry.ts`: `FunctionContext.argumentsAsHanded`, the call's arguments as the evaluator hands them to its handler.
- `answeredReferences.ts` `handingArguments` gives a context that hands them through `argumentsAsReferences`; the
  evaluator's function context and the reference probes that reach the picker (`boundReferenceOf`, `calledReferenceOf`,
  `decisionsHeld.ts`) carry it.
- `chosenArgument.ts` `pickedArgument` gives the pick the handed arguments. Where the pick leaves a fallback it reads only
  when needed (`leavesFallback`), that place is handed as written, so its draw stays the pick's.
- `handedArgumentsKept.ts`: the handing a pick makes is kept for the cell being calculated, and the call evaluated after
  the pick declines (`callArgumentsAsReferences`) takes it rather than deciding again, so a choice is decided as often
  under an aggregate as alone. Kept only where each argument answers alike again and writes no name the engine binds
  (a LAMBDA's value may stand behind the same text). One frame per cell, opened in `calculator.ts`.

The arguments are handed in the order the call alone hands them, so spills are laid out in that order, and a pick
naming a missing sheet still declines before anything is handed (`pickedArgument`'s `namesMissingSheet` check).

Handing can fail as the call alone fails: a lookup array reaching a missing sheet through a call
(`IF(TRUE,INDEX(Missing!A1,1))`, `IF(TRUE,A1:A2,Missing!A1)` beside a calculated fallback, the rest of #592) now answers
the call's `#REF!` under an aggregate, as alone, where the pick had found a value.

A lookup array beside an unused 3-D span over a missing sheet or another workbook's cell (`IF(TRUE,A1,Missing:S!A1)`)
was searched as written, so `ROW`, `ISREF`, `COUNTBLANK` and `COUNTA` of the call read its value; the call alone is
handed `A1`, so these now read the reference it picks (`test_xlookupPickedLookupArray.ts` updated).

## Left out

- A lookup array that is one value decided by a choice (`XLOOKUP(2,IF(A1=1,2),B4,99)`) is searched as no cell alone as
  well as under an aggregate: a different path (the handler's own reading of one value), #889.

## Tests

`tests/engine/test_xlookupHandedArguments.ts`: the #667 and #784 forms in every match mode, alone and under SUM,
AVERAGE, MIN and MAX; a calculated lookup value naming an empty cell; a LAMBDA called with different values; #780's
acceptance cases (a reference picked beside an unused missing-sheet branch, competing spills); #592's missing-sheet
forms; and a choice decided as often under SUM as alone.
