# fix: a draw handed to a helper by name is not read ahead as text answering alike (part of #583)

## Problem

`evaluatesAlike` (answersAlike.ts) decides whether text answers alike each time it is evaluated, so a reader may
evaluate it ahead and the call evaluate it again. It looked only at names written as calls, so a draw handed to a
helper by name (`REDUCE(1,{100},RANDBETWEEN)`) read as answering alike. A catcher's probe (blankChoice.ts `readAhead`)
then drew it ahead: `=IFERROR(INDEX(IF(TRUE,IF(REDUCE(1,{100},RANDBETWEEN)/0,1,4),0),1),42)&"|"&RAND()` drew twice and
RAND() took a later draw. Several callers already patched this by adding `handedDrawStarts` beside the check
(drawnArgumentOrder.ts, referenceCalls.ts `answersAlikeReadAhead`).

## Change

`evaluatesAlike` also answers false for text handing a draw to a helper (`handedDrawStarts`), so every reader treats it
as the same draw written as a call.

## Left out

- The SUM rows of #583 (`SUM(RAND(),IF(D>50,S!A1,S!B1))`, `SUM(D,IF(D>50,…))`) now read as the direct draw does, which
  since #604 is decided ahead of the earlier draw: #685.
- `RAND()+(D>50)`, the operator form without a choice: #683.

## Verification

- `tests/engine/test_handedDrawAlike.ts`: `evaluatesAlike` both ways; the IFERROR row against its `LET` form; the #583
  shapes with the helper draw against the same draw written as a call. Red on main.
- Full suite.
