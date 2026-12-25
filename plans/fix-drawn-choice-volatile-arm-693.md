# fix: hold a drawn choice whose answer may answer anew, reading only the answer it picks (part of #693)

## Problem

A choice that may pick a reference and draws in its condition is held only when every other argument answers alike
(`heldDecisions.ts`, `decisionShaped`). A volatile call in an answer, picked or not (`NOW()`, `RAND()`, a draw handed to
a helper), vetoes the hold, so the blank probe reads a picked blank as 0: `ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))` is
FALSE where `LET` binding the decider answers TRUE. IFS, CHOOSE and SWITCH the same.

## Change

`decisionShaped` requires the conditions and cases (the arguments that are not answers) to answer alike, no longer the
answers. A decision with an answer that may answer anew carries a `Picking`: the call written with its held decider and
each answer as its place (`IF(held,1,2)`). `withDecisionsHeld` first holds every decider and leading draw, in order,
as an outer LET binds them, then resolves each choice: `decidedText` evaluates the places call and writes in the
choice's place

- the answer it picks, alone (a reference as written, an empty answer as 0, any other in brackets), so that answer is
  read in the formula after every decider, as LET reads the call;
- the value the call answers where it picks none (an error, FALSE, #N/A from SWITCH);
- the value of the call with its decider held where it answers element by element (an array decider).

Such a choice was not held before, so it is held only where the formula, its held spans written as 0, draws nothing
else (`decisionSpans`); otherwise it is read as before. A choice whose answers all answer alike is held as before.

Parity with LET is for the shapes tested; a reader taking a choice's answer as a range (`SUMIF`'s sum range) or an
answer read element by element are read as the call with its decider held was.

## Tests

- `tests/engine/test_drawnChoiceVolatileArm.ts` (new): the issue's rows by literal answer and draw count, native and
  scripted; LET parity rows for IF, IFS, CHOOSE, SWITCH, errors, no match, an array decider, a reference picked, a
  sheet reference, an earlier direct draw, sibling choices, an empty answer, a helper called in the picked answer;
  all three test groups fail on main.
- `tests/engine/test_drawnDecisionHeld.ts`: two rows pinned as not held (an answer drawing in INDEX, a draw handed to
  MAP) are held now; they move to the new suite with LET parity.

## Left as is

- `ISBLANK(IFERROR(IF(RANDBETWEEN(1,1),INDEX(A11,1),0),RAND()))`: the IF answers no reference written, so it is no
  decision held; #693 stays open for it and the workbook-function row.
- #727: `LET` binding a computed FALSE answers IF's reference shape, so `ROWS(IF(draw,A1:A3,RANDARRAY(2)))` is not
  compared against `LET`.
