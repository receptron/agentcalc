# OFFSET over an INDEX taken element by element reads its area once (part of #279)

## Problem

`=OFFSET(INDEX((A1:A2,A3:A4),{1;2},1,IF(RAND()<0.5,1,2)),0,0)` drew twice. `offsetReference` checks its base for an
error (`rangeArgumentError` → `computedRangeError`) and then resolves it (`offsetBase`); both read the INDEX through
`liftedIndexReference`, whose area is drawn each time. `liftedIndexReference` keeps the area it read for a later
reading of the same call, but only under a reader scope on that call (`readAheadValues.ts`), and OFFSET opened none.
With an area that draws between a valid and a failing one, the check and the resolution could disagree
(`IF(RAND()<0.5,3,2)` checked as area 2 and resolved as area 3 answered `#REF!`).

## Change

What is PERMITTED, all else as before: OFFSET's base, out of its brackets, when it is one INDEX call lifting over its
positions with an area written other than a plain number, is read in a scope of its own, opened before the check and
closed once the base is resolved, before the displacements are read. The existing INDEX key (`indexAreaKey`) does the
handoff; nothing else changes.

## Left out

- OFFSET over a picked INDEX: #642 already reads it once (`NotedBase`).
- An INDEX whose positions are rewritten, range ends, readers through other calls: later pieces of #279.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: the base checked and resolved from one draw (bare, bracketed, under ROWS,
  an area failing or valid by draw, positions by column); another occurrence of the INDEX draws its own; plain-number
  areas and a single-area INDEX as before. Red on main for the drawing cases.
- Old and new compared over generated non-volatile OFFSET calls (unions and single areas, array, range and scalar
  positions, areas written as calls, text, references, errors, left out or plain, displacements and sizes, brackets,
  and value, reference and aggregate readers): no grid differs.
