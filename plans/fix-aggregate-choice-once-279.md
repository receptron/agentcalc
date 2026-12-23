# fix: AGGREGATE's reference form (functions 1–13) skips a choice's unused reading ahead (#279, case 4)

## Problem

`aggregateHandler` (functions/aggregate.ts) read the fourth argument ahead with `readFourth`, through `referenced`,
for every function. For functions 1–13 a call that may answer a reference (`IF`, `CHOOSE`, `INDEX`, …) is told
"undecided" from its text alone, so that reading decided neither lifting nor refusal; its value was handed on only
where `keepsReading` holds, and a choice fails `keepsReading`. The function then read the argument itself, so
`=AGGREGATE(9,4,A1:A4,IF(RAND()<0.5,{1,2},{3,4}))` drew twice and answered from the second draw.

## Decision (case 4 of the Codex consult posted on #279)

- `readingUnused`: for functions 1–13, a fourth argument that `argumentKind` tells as undecided unread and that fails
  `keepsReading` is not read ahead; `fourth` is null, as for a plain reference, and the function reads it once.
- Only where reading it ahead has no effect on anything else either (review round 1): the choice reads no cell and
  draws no chart (`readsNoCell`: no reference, range, spill or sheet written, only built-ins that read no cell by text
  or formula text from cells, no SPARKLINE), and every other argument is empty or a sole reference. Otherwise the
  reading ahead decided spill order (`IF(TRUE,SUM(B2#),0)` beside `C1`), reported its failure or loop before a refusal
  or a later argument's failure, and drew a chart for a refused call; those keep main's reading ahead.
- Functions 14–19 (k) and arguments that keep their reading are unchanged.

## Verification

- `tests/engine/test_aggregateReferencesReadOnce.ts`: with `RAND` scripted, IF and CHOOSE choices over tables and
  values, options 4 and 6, both branches, beside another reference, answer from the first draw with one draw; a
  choice reading cells and two choices keep main's draws; k in function 14 keeps its one reading; the spill order,
  the failure, loop and later failure diagnostics and the refused call's chart stay as on main. The test that pinned main's
  second draw is replaced. The new cases fail on main, the function 14 control passes there.
- Old against new over generated AGGREGATE calls (functions 1–19, options 0–7, references, unions, values, errors,
  choices, lookups, INDEX/OFFSET/INDIRECT, SPARKLINE, competing spills, throwing conditions, a loop through the cell,
  other arguments often only references, wrapped in IFERROR, SUM and ROWS): identical values over the whole sheet,
  sheet errors and charts. Hand probes of a throwing choice, an error branch, a missing sheet and a spill reference agree.

## Left open

A choice reading cells, drawing a chart, or beside another calculated argument is still read ahead and again. With
errors left out (options 2, 3, 6, 7) a choice answering one value is still read again by the function, since a
choice is not handed on as its value (`readsAsOneValue`). The other cases of #279 (an array-decided IF, a lifted
INDEX area, the retry of a failed reference, a catcher's blank) are separate PRs.
