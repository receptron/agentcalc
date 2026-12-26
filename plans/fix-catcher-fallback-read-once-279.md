# Catcher first argument read once whatever its fallback (part of #279)

## Problem

`=SINGLE(IFERROR(INDEX(A1:A4,IF(RAND()<0.5,1,2)),A3))` drew twice and answered from the second draw. The catcher keeps
its first argument, one INDEX, OFFSET or INDIRECT call, as its decision evaluated it (caughtArgument.ts), but only
before a fallback written as a number or logical literal. That restriction exists for a failure: kept as a value, it
would let the catcher be taken over a fallback answering a table where the failure thrown would have stopped it.

A fallback written as a reference call (`INDEX(A1:A4,1)`, `OFFSET(A1,0,0)`) had a second cause: `referencedOperands`
rewrites that call as its reference before the catcher is calculated, and the carry through the rewrite renamed only
the scope's queued keys, not its single values, nor the catcher's `CAUGHT` key.

## Rule

What is PERMITTED, all else as before:

- `keepCaughtArgument` keeps a first argument whose value is no error (nor text spelling one) before any fallback: the
  catcher answers that value and never selects its fallback, though a lift may still evaluate the fallback for its
  shape. An error, or text spelling one, is still kept only before a plain fallback.
- `carryReadAheadThroughRewrite` renames the scope's single values as it renames its queued ones, and `rekeyedCall`
  renames the catcher's own `CAUGHT` key at its first place as it renames the call's own keys.

## Left out

- A first argument that is an INDEX over a union with lifted positions (`INDEX((A1:A2,A3:A4),{1;2},1,…)`) before a
  fallback written as a reference call still draws twice: it answers a table, so the catcher keeps nothing, and the
  area keep follows another path.
- An error first argument before a fallback that is no literal still draws twice, as the existing restriction requires.

## Verification

- `tests/engine/test_failedReferenceReadOnce.ts`: under AGGREGATE's k, SINGLE, SUM, ROWS and ISREF, with fallbacks that
  are references, ranges, text, tables, calls, reference calls and a range ending in one, the catcher draws once and
  answers as RAND answering its first draw every time.
- `tests/engine/test_caughtArgument.ts`: the keep rule in both directions.
- `tests/engine/test_readAheadValues.ts`: the caught value carried through the rewrite, and the rename limited to the
  catcher's own key at its first place.
- Each of the three source parts, reverted alone, turns a test red.
- Old (main) and new compared over generated catchers, first arguments, positions, fallbacks and readers: non-volatile
  formulas never differ, and no answer differs; changed volatile formulas draw fewer times.
