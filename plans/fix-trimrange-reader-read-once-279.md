# A reader of TRIMRANGE over an INDEX taken element by element reads its area once (part of #279)

## Problem

`=ROWS(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,IF(RAND()<0.5,1,2))))` drew twice. The reader resolves its argument as a
reference first: `trimRangeReference` checks the range for an error (`rangeArgumentError`), which reads the INDEX's
area through `liftedIndexReference`. The reader's scope (readAheadValues.ts) is on the TRIMRANGE call, not the INDEX,
so nothing was kept, and TRIMRANGE's own calculation, which the reader falls back on, drew the area again. Readers whose
answer depends on the area (`SINGLE`, `AGGREGATE`'s k, an outer `TRIMRANGE`) answered from the second draw.

## Change

What is PERMITTED, all else as before:

- `trimRangeReference`, when the innermost scope is a reader's of this TRIMRANGE call itself and its range is one INDEX
  call lifting over its positions with an area written other than a plain number (`liftedIndexCall`, as OFFSET's base),
  checks the range in a scope of that INDEX, and on leaving hands what it kept to the reader's scope
  (`leaveReadAheadArgumentHanding`).
- TRIMRANGE's handler opens its range's scope with `enterReadAheadArgumentOf`, which takes what the innermost scope
  queued only when that scope is the reading of this TRIMRANGE call itself. The existing INDEX key does the rest.

Only the reader's argument being this call (after a choice is followed to it) lets anything be handed: another
occurrence written alike is not that argument, and nothing written inside the call can be written alike.

## Left out

- Range ends, rewritten positions, d1 and d2 under a reader: later pieces of #279.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: ROWS, ISREF, SINGLE, AGGREGATE's k, an outer TRIMRANGE, a mode written,
  positions by column, a reader through a choice, an area failing by draw; another occurrence and a mode draw their own.
  Red on main.
- `tests/engine/test_readAheadValues.ts`: the handoff is taken only by the call's own scope, in the same cell, once.
- Old and new compared over generated non-volatile TRIMRANGE calls under each reader (unions, single areas and arrays,
  array, range and scalar positions, areas written as calls, text, references, errors, left out or plain, modes,
  brackets): no grid differs.
