# A reader of TRIMRANGE over an INDEX taken element by element reads its area once (part of #279)

## Problem

`=ROWS(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,IF(RAND()<0.5,1,2))))` drew twice. The reader resolves its argument as a
reference first: `trimRangeReference` checks the range for an error (`rangeArgumentError`), which reads the INDEX's
area through `liftedIndexReference`. The reader's scope (readAheadValues.ts) is on the TRIMRANGE call, not the INDEX,
so nothing was kept, and TRIMRANGE's own calculation, which the reader falls back on, drew the area again. Readers whose
answer depends on the area (`SINGLE`, `AGGREGATE`'s k, an outer `TRIMRANGE`) answered from the second draw.

## Change

What is PERMITTED, all else as before:

- `trimRangeReference`, when the innermost scope is a reader's of this TRIMRANGE call itself, as written, and its range
  is one INDEX call lifting over its positions with an area written other than a plain number (`liftedIndexCall`, as
  OFFSET's base), checks the range in a scope of that INDEX, and on leaving hands what it kept to the reader's scope,
  marked as handed for `TRIMRANGE(<that INDEX>)` (`leaveReadAheadArgumentHanding`). A repeated check takes what an
  earlier one handed and hands it on again.
- TRIMRANGE's handler opens its range's scope on the range out of its brackets with `enterReadAheadArgumentOf`, which
  takes what the innermost scope, the same cell's, was handed for `TRIMRANGE(<that range>)`, and moves it. The handler
  is given its range without grouping brackets, so the mark, not the reader's written text, is what it matches.

Only a reader whose argument is this call (after a choice is followed to it) gets anything handed: another occurrence
written alike is not that argument, and nothing written inside the call can be written alike.

## Left out

- An area that draws without a choice (`1+INT(2*RAND())`) is read ahead at the formula root before any reader opens a
  scope, standalone too: #724.
- Range ends, rewritten positions, d1 and d2 under a reader: later pieces of #279.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: ROWS, ISREF, SINGLE, AGGREGATE's k, an outer TRIMRANGE, a mode written,
  positions by column, a reader through a choice, the INDEX in brackets, an area failing by draw; another occurrence
  and a mode draw their own.
  Red on main.
- `tests/engine/test_readAheadValues.ts`: the handoff is taken only by a scope opened for the call it was handed for, in
  the same cell, once; each guard turns a test red when removed.
- Old and new compared over generated non-volatile TRIMRANGE calls under each reader (unions, single areas and arrays,
  array, range and scalar positions, areas written as calls, text, references, errors, left out or plain, modes,
  brackets): no grid differs.
