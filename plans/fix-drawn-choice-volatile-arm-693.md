# fix: hold a drawn choice whose answer may answer anew (part of #693)

## Problem

A choice that may pick a reference and draws in its condition is held only when every other argument answers alike
(`heldDecisions.ts`, `decisionShaped`). A volatile call in an answer, picked or not (`NOW()`, `RAND()`, a draw handed to
a helper), vetoes the hold, so the blank probe reads a picked blank as 0: `ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))` is
FALSE where `LET` binding the decider answers TRUE. IFS, CHOOSE and SWITCH the same.

## Change

`decisionShaped` requires the conditions and cases (the arguments that are not answers) to answer alike, no longer the
answers. Such a choice is held as any other: its decider is drawn once, ahead, and the call is read with the held value
in its place (`decidedBy`), which is the call `LET` binding the decider reads.

Its answers that answer alike must be single values (a cell, a number, a text, a logical): beside a range answer, a
choice decided by a held value reads its volatile answer once per cell of the range (#732).

Such a choice was not held before, so `decisionSpans` holds it only where the formula, its held spans written as 0,
draws nothing else; otherwise it scans again with answers required to answer alike (`spansIn`'s `volatileAnswers`),
which finds the decisions main holds, a choice around one not held included. `drawnDecision` checks its decider for
decisions in that strict form, so a choice whose decider holds a newly held one is held whole, as on main.

This PR's first form wrote the picked answer alone in the choice's place; Codex's rounds showed that reads differently
from LET (range readers, spill and reference probes, order of an array answer), and the call with its decider held
already answers as LET does.

## Tests

- `tests/engine/test_drawnChoiceVolatileArm.ts` (new): the issue's rows by literal answer and draw count, native and
  scripted; LET parity rows for IF, IFS, CHOOSE, SWITCH, errors, no match, an array decider, a reference picked, a
  sheet reference, an earlier direct draw, sibling choices, range readers, a spill probe, an empty answer, a helper
  called in the picked answer; a choice around one not held keeps main's span. Three of the tests fail on main.
- `tests/engine/test_drawnDecisionHeld.ts`: two rows pinned as not held (an answer drawing in INDEX, a draw handed to
  MAP) are held now; they move to the new suite with LET parity.

## Left as is

- `ISBLANK(IFERROR(IF(RANDBETWEEN(1,1),INDEX(A11,1),0),RAND()))`: the IF answers no reference written, so it is no
  decision held; #693 stays open for it and the workbook-function row.
- #727: `LET` binding a computed FALSE makes IF answer its reference argument's shape; a choice held here reads as
  `LET` does and shares it.
