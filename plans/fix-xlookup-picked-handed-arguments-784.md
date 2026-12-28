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

- `registry.ts`: `FunctionContext.argumentsAsHanded`, a call's arguments as the evaluator hands them to its handler.
- `answeredReferences.ts` `handingArguments` gives a context carrying it; the evaluator's function context and the
  reference probes that reach the picker (`boundReferenceOf`, `calledReferenceOf`, `decisionsHeld.ts`) carry it.
  `pickedArguments` first reads the arguments as the handler is given them (`emptyArgumentsAsRead`, a trailing empty
  one dropped by `handedArguments`), then hands each as `argumentsAsReferences` did (`handedArgument`). A place the
  call reads only when needed (XLOOKUP's if_not_found) is handed too where it answers alike again, as the call's own
  evaluation hands it ahead of its handler: a fallback whose handing fails (a choice reaching a missing sheet) fails the
  pick as it fails the call. One that may draw is left as written, its draw the call's to take in its turn. A handing
  that fails declines the pick (`pickedOrNone` around the whole probe), and so does a picked fallback naming a missing
  sheet: the reader then reads the call's own `#REF!` (`COUNTA` counts it, as on main).
- `xlookup.ts` `xlookupChosenArgument` asks for the handed arguments only after `mayPick` has declined, from the text
  alone, a lookup value answering a table (the call alone is lifted before anything is handed) and a return array
  that answers a value by its grammar (`answersValueByGrammar`), so neither is decided ahead.
- `handedArgumentsKept.ts`: each argument a pick hands is kept, keyed by cell, the whole call and the place, at the depth
  of the formula evaluation it was made in (frames opened in `evaluator.ts` around `evaluateReferenced`). Picks in the
  same evaluation share it; the call's own evaluation, opened directly inside that one after a declined pick
  (`callArgumentsAsReferences`), takes it once; any other evaluation (a LAMBDA's body, a later call) hands anew, and
  the handings are dropped when their evaluation ends. Each cell's calculation (`calculator.ts`) starts handings of its
  own, so a workbook calculated while the call is read cannot take them. Kept only for an argument that answers alike
  again. The pick checks the arity of the arguments as read (`argumentsAsRead`), a trailing empty one dropped.

The pick hands nothing for a call the evaluator lifts (`liftedOperands`: a range or table of lookup values); each
element is then read as that call is alone. A pick whose argument in a place it always reads is a bare reference to a
missing sheet still declines before anything is handed (`pickedArgument`'s `namesMissingSheet` check). Handing runs
before the pick's search and in the order of the places, so the lookup array is handed before the lookup value is
searched; main's pick read the lookup value first, so where both spill into one cell the winner can differ from main (it
now agrees with the same call whose return array no pick reads). Counts: a choice that draws is drawn exactly as often
as the call alone, nested or not (decisions held as before), and every answer, a reference's identity included, is the
call alone's; a calculation that answers alike may be calculated more often than alone, its answer unchanged. In a cell
that catches, a fallback caught inside (`IFERROR(Missing!A1,0)`) is handed as the call's own evaluation there hands it,
which fails (`untoldCatchScope.ts`), so the outer catcher answers as it does for the call whose pick declines. A range
of lookup values, one cell included (`A1:A1`), is lifted and read by element, not as its cell.

Handing can fail as the call alone fails: a lookup array reaching a missing sheet through a call
(`IF(TRUE,INDEX(Missing!A1,1))`, `IF(TRUE,A1:A2,Missing!A1)` beside a calculated fallback, the rest of #592) now answers
the call's `#REF!` under an aggregate, as alone, where the pick had found a value.

A lookup array beside an unused 3-D span over a missing sheet or another workbook's cell (`IF(TRUE,A1,Missing:S!A1)`)
was searched as written, so `ROW`, `ISREF`, `COUNTBLANK` and `COUNTA` of the call read its value; the call alone is
handed `A1`, so these now read the reference it picks (`test_xlookupPickedLookupArray.ts` updated).

## Left out

- A lookup array that is one value decided by a choice (`XLOOKUP(2,IF(A1=1,2),B4,99)`) is searched as no cell alone as
  well as under an aggregate: a different path (the handler's own reading of one value), #889.
- Competing spills between if_not_found and the match mode lay out differently under an aggregate, as on main: the
  handler path reads the fallback before the mode, #895.

## Tests

`tests/engine/test_xlookupHandedArguments.ts`: the #667 and #784 forms in match modes 1, -1, 0, 2 and 3, alone and under SUM,
AVERAGE, MIN and MAX; a calculated lookup value naming an empty cell; a LAMBDA called with different values; #780's
acceptance cases (a reference picked beside an unused missing-sheet branch, competing spills); #592's missing-sheet
forms; trailing empty arguments; a workbook calculated while the call is read; and SPARKLINE counts alone and under SUM (lifted lookup values, value return arrays,
drawing and LAMBDA-bound fallbacks, a LAMBDA called again, an unused fallback on a hit, the call picked outside a LAMBDA and inside it, reference readers).
