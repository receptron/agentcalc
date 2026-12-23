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
- Only where the reading ahead has no effect but its value, so its timing decides nothing (review rounds 1–3):
  the choice is `isCellFreeChoice`: written only with numbers, text, TRUE/FALSE, array constants, operators and the
  calls IF, CHOOSE, IFERROR, IFNA, AND, OR, NOT, RAND, RANDBETWEEN, each given an argument count it takes, so it
  reads no cell, draws no chart and throws nothing. Any other token (a bracket, a name glued to a digit, a sheet,
  error or reference sign) fails it, since the evaluator may read a cell or a call there (`IF([B2],1,2)`,
  `IF(TRUE,1B2,2)`). Every other argument is empty or a sole reference. Every other choice keeps its
  reading ahead: there its timing decided spill order (`IF(TRUE,SUM(B2#),0)` beside `C1`), which failure or loop is
  reported first (`IF(ABS(),1,2)` beside `Missing!A1`, a `CELL` reading its own cell), and a refused call's chart.
- Functions 14–19 (k) and arguments that keep their reading are unchanged.

## Verification

- `tests/engine/test_aggregateReferencesReadOnce.ts`: with `RAND` scripted, IF and CHOOSE choices over tables and
  values, options 4 and 6, both branches, beside another reference, answer from the first draw with one draw; a
  choice reading cells and two choices keep main's draws; k in function 14 keeps its one reading; the spill order,
  the failure, loop and later failure diagnostics, a failing choice beside a reference (with spills and a chart
  elsewhere on the sheet), a CELL reading its own cell and the refused call's chart stay as on main;
  `isCellFreeChoice` in both directions. The test that pinned main's
  second draw is replaced. The new cases fail on main, the function 14 control passes there.
- Old against new over generated AGGREGATE calls (functions 1–19, options 0–7, references, unions, values, errors,
  choices, lookups, INDEX/OFFSET/INDIRECT, SPARKLINE, competing spills, throwing conditions, a loop through the cell,
  other arguments often only references, wrapped in IFERROR, SUM and ROWS): identical values over the whole sheet,
  sheet errors and charts. Hand probes of a throwing choice, an error branch, a missing sheet and a spill reference agree.

## Left open

Every choice outside that allowlist, or beside another calculated argument, keeps its reading ahead, so it is
read again unless a failure or refusal ends the call first. With errors left out (options 2, 3, 6, 7) an eligible
choice answering one value may still be read again by the function, since a choice is not handed on as its value
(`readsAsOneValue`). The other cases of #279 (an array-decided IF, a lifted
INDEX area, the retry of a failed reference, a catcher's blank) are separate PRs.
