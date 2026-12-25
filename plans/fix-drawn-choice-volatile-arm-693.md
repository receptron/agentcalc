# fix: hold a drawn choice whose answer may answer anew (part of #693)

## Problem

A choice that may pick a reference and draws in its condition is held only when every other argument answers alike
(`heldDecisions.ts`, `decisionShaped`). A volatile call in an answer, picked or not (`NOW()`, `RAND()`, a draw handed to
a helper), vetoes the hold, so the blank probe reads a picked blank as 0: `ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))` is
FALSE where `LET` binding the decider answers TRUE. IFS, CHOOSE and SWITCH the same.

## Change

`decisionShaped` requires the conditions and cases (the arguments that are not answers) to answer alike, no longer
every answer. Where an answer may answer anew, each answer must take one read: left empty, a single value written (a
cell, a number, a text, a logical) or a lone `RAND()`, `NOW()`, `TODAY()` or `RANDBETWEEN` of two values written
(`readsOnce`, each call with as many arguments as it takes), and the decider must be written of single values, such
calls and operators (`decidesOnce`): an array decider reads a picked volatile answer once per element. The
choice must also sit at the top of the formula or, through every enclosing call, in an IS function, N, T, NOT, SUM, IF
or IFERROR (`READ_ONCE_AROUND` in `spansIn`): a lifted or positional reader (INDEX, ABS, MATCH, CHOOSE's decider)
reads the answer more than once. Quoted text with an inner quote, a cell on another sheet, a bracketed call argument
and a cell past the grid are read as before. A held call is probed and spread before it is read, so a range or array answer, or a volatile answer that
expands or is probed by more than one read, would read its draw more than once (#732, Codex round 3); those choices are
read as before. Such a choice is held as any other: its decider is drawn once, ahead, and the call is read with the held
value in its place (`decidedBy`), which is the call `LET` binding the decider reads.

Such a choice was not held before, so `decisionSpans` holds it only where the formula, its held spans written as 0,
draws nothing else, and the spans keep every span main holds (a choice newly held inside a held decider would replace
that one); otherwise it scans again with answers required to answer alike (`spansIn`'s `volatileAnswers`), which finds
the decisions main holds. `drawnDecision` checks its decider for decisions in that strict form, so a choice whose
decider holds a newly held one is held whole, as on main.

This PR's first form wrote the picked answer alone in the choice's place; Codex's rounds showed that reads differently
from LET (range readers, spill and reference probes, order of an array answer), and the call with its decider held
already answers as LET does.

## Tests

- `tests/engine/test_drawnChoiceVolatileArm.ts` (new): the issue's rows by literal answer and draw count, native and
  scripted; LET parity rows for IF, IFS, CHOOSE, SWITCH, errors, no match, a reference picked, a
  sheet reference, an earlier direct draw, sibling choices, an empty answer; held span texts in order, a leading draw
  included; a choice around one not held, and choices held before around a newly eligible one, keep main's spans;
  answers that take more than one read (an expression, INDEX, MAP, OFFSET, RANDARRAY, a range, a malformed or
  range-bounded call), choices inside a lifted or positional reader, and deciders that may answer more than one value are not held and answer and draw as on main. Three of the tests fail on main.

## Left as is

- `ISBLANK(IFERROR(IF(RANDBETWEEN(1,1),INDEX(A11,1),0),RAND()))`: the IF answers no reference written, so it is no
  decision held; #693 stays open for it and the workbook-function row.
- #727: `LET` binding a computed FALSE makes IF answer its reference argument's shape; a choice held here reads as
  `LET` does and shares it.
