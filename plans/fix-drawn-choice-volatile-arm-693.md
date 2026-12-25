# fix: hold a drawn choice whose answer reads the clock (part of #693)

## Problem

A choice that may pick a reference and draws in its condition is held only when every other argument answers alike
(`heldDecisions.ts`, `decisionShaped`). A volatile call in an answer, picked or not (`NOW()`, `RAND()`, a draw handed to
a helper), vetoes the hold, so the blank probe reads a picked blank as 0: `ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))` is
FALSE where `LET` binding the decider answers TRUE. IFS, CHOOSE and SWITCH the same.

## Change

`decisionShaped` requires the conditions and cases (the arguments that are not answers) to answer alike, no longer
every answer. Where an answer may answer anew, each answer must draw nothing when read again (`readsTheClock`): left
empty, a single value written (a number, a text, a logical, a cell on the grid) or `NOW()` or `TODAY()`, and its decider must write no union (`LET` probes a union and reads the decider again, a held
decider is read once) and choose no function (`LET` binds it unread). Such a choice
is held as any other: its decider is drawn once, ahead, and the call is read with the held value in its place
(`decidedBy`), which is the call `LET` binding the decider reads.

A held call may be read more than once: by the blank and reference probes, by a call lifted over it, per element of an
array decider, per cell of a range answer (#732), or again when the evaluator reads a fragment of the formula. A clock
answer read again draws nothing, so none of these changes the draws. An answer that draws (`RAND()`, `RANDBETWEEN`, a
draw in an expression or a helper) would draw once per read; Codex rounds 3 to 6 found such reads through each of those
paths, so those choices are read as before and #693 stays open for them.

Such a choice was not held before, so `decisionSpans` keeps the spans found with clock answers allowed only where every
span is one the strict form holds, or where all of these hold: they include every span the strict form holds
(`keepsEvery`: a choice newly held inside a held decider would replace it); no held decider, a strict sibling's
included, writes a union or chooses a function (`bindsAsHeld`); no unary plus or range chain is written in the text scanned, each fragment the evaluator reads again being scanned on
its own (the evaluator drops the plus and bounds the chain before `LET` binds, which may bare a union or decision only `LET` finds); and the formula with its held spans written as 0 has
nothing else that may answer anew, a draw, a clock or a sampler named (a newly held decider would be drawn ahead of it).
Otherwise it scans again with answers required to answer alike (`spansIn`'s `volatileAnswers`), which gives main's
spans. `drawnDecision` checks its decider for decisions in that strict form.

## Tests

- `tests/engine/test_drawnChoiceVolatileArm.ts` (new): the issue's rows with `NOW()` and `TODAY()` by literal answer
  and draw count, native and scripted; LET parity rows for IF, IFS, CHOOSE, SWITCH, an error decider, no match, a
  reference picked, a sheet reference, an earlier direct draw, sibling choices, an array decider, lifted and
  positional readers, an `IFERROR` fallback range, a fragment read again; empty answers; held span texts in order, a
  leading draw included; choices held before around a newly eligible one keep main's spans; another draw left, a range
  answer, a name past the grid and drawing answers hold nothing.

## Left as is

- Answers that draw (`ISBLANK(IF(RANDBETWEEN(1,1),A11,RAND()))`): need the held call's picked answer read once.
- `ISBLANK(IFERROR(IF(RANDBETWEEN(1,1),INDEX(A11,1),0),RAND()))`: the IF answers no reference written, so it is no
  decision held; #693 stays open for it and the workbook-function row.
- #727: `LET` binding a computed FALSE makes IF answer its reference argument's shape; a choice held here reads as
  `LET` does and shares it.
