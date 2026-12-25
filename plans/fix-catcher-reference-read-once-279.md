# A catcher's first argument written as one reference call is read once (part of #279)

## Problem

`=AGGREGATE(14,4,A1:A4,IFNA(INDEX(A1:A4,IF(RAND()>0.2,9,1)),1))` drew twice and answered from the second draw;
`=ISREF(IFERROR(INDEX(…),1))` drew twice too. The reader (`referenced`) decides the catcher ahead: `handingChosenOf`
evaluates the first argument (one draw). The decision evaluated `A1:A4`, so `classifyingChoice` leaves the catcher to be
calculated as written (`UNSETTLED`, kept: a computed range is read otherwise by a decision than by the call). That
calculation took the catcher over its operands (`evaluateCallOverArrays`) and then through its handler, each evaluating
the first argument again.

## Change

What is PERMITTED, all else as before: the first argument of IFERROR or IFNA, written as one INDEX, OFFSET or INDIRECT
call, where the fallback is a number or logical literal or empty (`IFERROR(x,)`), as the catcher's decision evaluated it, is handed to the catcher's own calculation of the same occurrence, in the
same cell, under the reader's scope on that argument (`readAheadValues.ts`), as #572 hands an INDEX area on.

- `readAheadValues.ts`: a scope also keeps an evaluation (`Attempted`: a value or what it threw), one per key, to be
  peeked or taken.
- `caughtArgument.ts` (new): keeps the catcher's first argument where it is one reference call and the evaluation
  answered one value or threw (a table is taken element by element, as before); `caughtOperands` hands it to the
  operand that is the whole first argument when the catcher is taken over its operands, leaving it kept;
  `takeCaughtArgument` hands it to the handler.
- `chosenArgument.ts` (`handingChosenOf`): records the first argument's evaluation and keeps it.
- `arrayEvaluation.ts`: a handed operand may be a failure, thrown where the operand would have thrown.
- `choosingHandler.ts`: the catcher's handler takes its kept first argument, throwing a kept failure, so IFERROR
  catches it and IFNA passes it on as they would their own.

`UNSETTLED` is unchanged: the catcher is still calculated as written; only the first argument's evaluation is shared.

The fallback is restricted because the decision reads a failure as an error value: handed on as such, it lets the catcher
be taken over a fallback that answers a table, where the failure thrown would have stopped it
(`=AGGREGATE(14,4,A1:A4,IFNA(INDEX(1/0,1),{1;2}))` is one `#DIV/0!`). With a plain fallback no operand is a table, so the
catcher falls to its handler either way, and the handler reads its first argument's failure as a value already.

## Left out

- Any other fallback: a table, a reference (`IFERROR(X,A3)`, where AGGREGATE also closes its scope before reading a
  scalar k), text, or a call (`IFNA(X,INDEX(A1:A4,1))`, rewritten to a reference before the catcher is calculated). Each
  draws twice, as on main.

- A fallback that is itself a drawing reference call, read when the first argument fails
  (`IFERROR(INDEX(…9…),INDEX(…))`): the fallback is read as a reference and then calculated again.
- A first argument that is not one whole reference call (`IFERROR(INDEX(…)+0,1)`), and readers that open no scope.

## Verification

- `tests/engine/test_failedReferenceReadOnce.ts`: AGGREGATE's k over IFNA / IFERROR of INDEX, OFFSET and INDIRECT
  answers from the one draw (a failed reference IFNA does not catch answers `#REF!`); ISREF, CELL and ROWS draw once;
  two catchers written alike draw once each; AGGREGATE answers as the catcher calculated alone. Red on main.
- `tests/engine/test_caughtArgument.ts`: what is kept and handed, and what is not.
- Old and new compared over generated non-volatile formulas (catchers over INDEX, OFFSET and INDIRECT with in-range,
  out-of-range, error, text, blank and array positions, fallbacks of values, references, arrays and errors, and reference,
  aggregate, counting and value readers): no grid differs. Keeping a wrong value instead changes answers in the same
  run, so the comparison reaches the handoff.
