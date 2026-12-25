# Fix: CUMCOUNT, the `by` keys and CORREL.CI on a reference too large to lay out (#722)

## Problem

CUMCOUNT's keys and the series functions' `by` keys (`groupsArg` / `groupKeysArg` in series-groups.ts: CUMSUM, DIFF,
PCTCHANGE, SHIFT, RANKS, ROLLING, EXPANDING, EWM, FILLNA, INTERPOLATE, ZSCORE, RESAMPLE) were read with `gridArg`, which
lays a huge, mostly blank reference such as `S!A1:XFD262144` out, so each answered #ERROR!. CORREL.CI read its two
sides with its own blank-aware read, past the paired-range fix of #733.

## Fix

- `keysBlock` reads the keys as `gridArg` does, except a reference too large to lay out, kept as its stored cells
  (`oversizedCells`, pairSides.ts).
- storedKeyGroups.ts (pure) groups stored keys as `keysPerPoint` and `groupedPoints` group laid-out ones:
  - `storedKeysByRow` makes the same size decision as `keysPerPoint`: each row is a key for a column of points, each
    column a key for a row of points, and any other size is #VALUE!;
  - `storedKeyGroups` answers the first error in the keys' reading order (row by row, or column by column for
    column keys), then the groups in the order their keys first appear. A key's identity is its non-blank cells at
    their offsets, so every key of blanks only is one group, as laid out.
- CUMCOUNT on stored keys counts each row as a key, and its spill is as tall as the reference.
- RESAMPLE puts each group's key cells before its rows, and keys too large to lay out are as wide as the reference.
  So once their shape fits and they hold no error, RESAMPLE answers #NUM!, the layout cap. Keys of this size are
  refused while they are read, before RESAMPLE checks its function; laid-out keys reach that check first.
- CORREL.CI reads each side through `pairSide` and pairs them with `pairedSides`. It still reads the second side
  only once the first holds no error.

## Left out

The one-value slots are #736. Readers of other families that the sweep found still laying such a reference out are
listed in #748.

## Unchanged on ordinary inputs

Keys and sides that are not too large to lay out are read by the same reader and reach the same code as on main. An
old-against-new run of generated formulas gave identical answers, with every spill joined into one text. It covered
CUMCOUNT, the series functions with `by` keys of every shape, and CORREL.CI.

## Tests

`tests/engine/test_storedKeyGroups.ts` checks `storedKeysByRow` and `storedKeyGroups` against `keysPerPoint` and
`groupedPoints` on the same cells laid out, over generated rectangles and point counts: the same shape decision, and
the same groups in the same order.

`tests/engine/test_groupKeysOversized.ts` covers:

- each reader on an empty huge reference;
- generated keys (number and text, case, blank and empty text, offsets, several components, errors) grouped from
  stored cells and from the same cells laid out, by rows and by columns, with the same answers;
- CUMCOUNT on stored keys against the same cells laid out, and counted down;
- a row series grouped by the columns of stored keys;
- RESAMPLE's #NUM!, and its key error answering before its function is checked;
- CORREL.CI's stored cells paired at their places, and repeated keys grouped in both orientations;
- the first error in reading order, after the shape check.
