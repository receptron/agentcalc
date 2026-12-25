# fix: a catcher's probe does not calculate a draw handed to a helper ahead (part of #583)

## Problem

A catcher or choice that may answer a blank cell is probed ahead (blankChoice.ts `blankChosen`): its deciding
arguments are calculated through `readAhead` only when `evaluatesAlike` says they answer alike. That looks only at
names written as calls, so a draw handed to a helper by name (`REDUCE(1,{100},RANDBETWEEN)`) passed, was drawn by the
probe, and drawn again by the call: `=IFERROR(INDEX(IF(TRUE,IF(REDUCE(1,{100},RANDBETWEEN)/0,1,4),0),1),42)&"|"&RAND()`
gave RAND() a later draw, and `ISBLANK(IF(SUM(MAP({1,1},{1,1},RANDBETWEEN)),A11,A1))` drew its decider twice.

## Change

`readAhead` also leaves a deciding argument that hands a draw to a helper (`handedDrawStarts`) unread, as
drawnArgumentOrder.ts and referenceCalls.ts `answersAlikeReadAhead` already do for theirs.

Making `evaluatesAlike` itself count a handed draw was tried first; it changes many readers that tests pin to main's
reading, so it is left as a wider question.

## Left out

- The SUM rows of #583 (`SUM(RAND(),IF(D>50,S!A1,S!B1))`, `SUM(D,IF(D>50,…))`) are decided ahead and held, as the same
  draw written as a call is since #604: #685.
- `RAND()+(D>50)`, the operator form without a choice: #683.

## Verification

- `tests/engine/test_handedDrawAlike.ts`: `blankChosen` calculates no deciding argument handing a draw, and still
  calculates one handing a function that answers alike; the IFERROR row against its `LET` form and its direct-draw form.
- `tests/engine/test_drawnDecisionHeld.ts`: the decider handing a draw by name is drawn as LET binds it (main drew it
  twice).
- Full suite.
