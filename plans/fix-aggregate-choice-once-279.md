# fix: AGGREGATE's reference form (functions 1–13) decides a choice once (#279, case 4)

## Problem

`aggregateHandler` (functions/aggregate.ts) read the fourth argument ahead with `readFourth`, through `referenced`,
for every function. For functions 1–13 a call that may answer a reference (`IF`, `CHOOSE`, `INDEX`, …) is told
"undecided" from its text alone, so that reading decided neither lifting nor refusal; its value was handed on only
where `keepsReading` holds, and a choice fails `keepsReading`. The function then read the argument itself, so
`=AGGREGATE(9,4,A1:A4,IF(RAND()<0.5,{1,2},{3,4}))` drew twice and answered from the second draw.

## Decision (case 4 of the Codex consult posted on #279)

- `readingUnused`: for functions 1–13, a fourth argument that `argumentKind` tells as undecided unread and that fails
  `keepsReading` is not read ahead; `fourth` is null, as for a plain reference, and the function reads it once.
- Functions 14–19 (k) and arguments that keep their reading are unchanged.

## Verification

- `tests/engine/test_aggregateReferencesReadOnce.ts`: with `RAND` scripted, IF and CHOOSE choices over tables and
  values, options 4 and 6, both branches, two choices written alike, answer from the first draw with one draw; a
  choice picking a reference answers as before; k in function 14 keeps its one reading. The test that pinned main's
  second draw is replaced. The new cases fail on main, the function 14 control passes there.
- Old against new over generated AGGREGATE calls (functions 1–19, options 0–7, references, unions, values, errors,
  choices, lookups, INDEX/OFFSET/INDIRECT, SPARKLINE, wrapped in IFERROR, SUM and ROWS): identical values, sheet
  errors and charts. Hand probes of a throwing choice, an error branch, a missing sheet and a spill reference agree.

## Left open

With errors left out (options 2, 3, 6, 7) a choice answering one value is still read again by the function, since a
choice is not handed on as its value (`readsAsOneValue`). The other cases of #279 (an array-decided IF, a lifted
INDEX area, the retry of a failed reference, a catcher's blank) are separate PRs.
