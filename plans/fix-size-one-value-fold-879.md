# ROWS and COLUMNS size a one-value fold by its reading ahead (part of #879)

## Problem

`=ROWS(REDUCE(1,{100},RANDBETWEEN)>50)` and the same `COLUMNS` drew the fold twice, where
`=LET(b,REDUCE(1,{100},RANDBETWEEN),ROWS(b>50))` draws it once. The evaluator reads a range place's argument ahead for
its error (`rangeReadingOf`): the fold's draw is handed by name, so the text answers alike by its calls and is read
ahead, and that reading is noted (`rangePlaceReads`) but not kept, as it drew. `sizeHandler` then sized the argument by
calculating it again through `lookupTable`.

## Rule

`sizedTable` (`src/engine/functions/lookup.ts`) sizes an argument holding a one-value fold (oneValueFolds.ts) by the
table noted for it ahead (`readAheadTableOf`), and only that argument: the reading stands for the argument as `LET`
binding the fold does, since reading it again would draw again. `readAheadTableOf` answers only where the argument was
read once and is written once among the call's arguments; any other argument, and one not read ahead, is read through
`lookupTable` as before. `calledGrid` already reads a lookup array this way.

## Left as on main

- an argument the read-ahead turns away, such as a choice handing the fold's draw (`ROWS(IF(F>50,{1;2},1))`), still
  read twice;
- an `INDEX` of a fold (`ROWS(INDEX(F>{1,2},1,0))`) draws fewer times than on main but still more than its LET form,
  as `INDEX` reads its table twice itself;
- `ROW` and `COLUMN`, which #879 does not report.

## Proof

- `tests/engine/test_sizeOneValueFold.ts`: each shape against its LET form by answer and draws, the controls with main's
  answers. Run on main's `lookup.ts`, the first case goes red.
- A differential over generated `ROWS`/`COLUMNS` calls (an argument holding a literal- or text-start fold in each of a set
  of expressions, and arguments holding none, alone and inside `&RAND()`, `RAND()&`, `SUM` and `+0`) run on main and on
  this branch, each beside the same formula with its folds bound by LET: every answer that changed equals its LET form
  but the `INDEX` rows above, which draw fewer times than on main, and no LET form holding a fold changed.
