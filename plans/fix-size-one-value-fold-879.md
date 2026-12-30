# ROWS and COLUMNS size a one-value fold by its reading ahead (part of #879)

## Problem

`=ROWS(REDUCE(1,{100},RANDBETWEEN)>50)` and the same `COLUMNS` drew the fold twice, where
`=LET(b,REDUCE(1,{100},RANDBETWEEN),ROWS(b>50))` draws it once. The evaluator reads a range place's argument ahead for
its error (`rangeReadingOf`): the fold's draw is handed by name, so the text answers alike by its calls and is read
ahead, and that reading is noted (`rangePlaceReads`) but not kept, as it drew. `sizeHandler` then sized the argument by
calculating it again through `lookupTable`.

## Rule

`sizedTable` (`src/engine/functions/lookup.ts`) sizes an argument by the table noted for it ahead (`readAheadTableOf`)
only where the call is the cell's whole formula (`isCellFormula`) and the argument is one one-value fold (oneValueFolds.ts) beside nothing but literals and operators
(`isLoneFoldExpression`: exactly one fold, calling nothing in its own arguments, so no fold nested in its array; beside it
only digits, operators, brackets, text, a whole `TRUE`/`FALSE` written without brackets and an exponent, which refuses
any call, name or reference). Calculating such an
argument draws the fold once and nothing else, so the reading stands for it as `LET` binding the fold does, and reading it
again would draw again. `readAheadTableOf` answers only where the argument was read once and is written once among the
call's arguments. Every other argument, and one not read ahead, is read through `lookupTable` as before: a call, a second
fold or a reference beside the fold may draw more than once, or out of written order, within that one reading; and in a
call with operators or callers around it, a draw written elsewhere in the cell may already run out of written order
around the reading ahead (`ROWS(F>50)&"|"&F` draws the second fold first on main too), so reusing it would change the
answer to one that is neither main's nor the LET form's.
`calledGrid` already reads a lookup array by its reading ahead.

## Left as on main

- an argument the read-ahead turns away, such as a choice handing the fold's draw (`ROWS(IF(F>50,{1;2},1))`), still
  read twice;
- an argument with a call, a second fold or a reference beside its fold (`ROWS(SEQUENCE(1+(F>50)))`, `ROWS(F+F>110)`,
  `ROWS(F>A1)`, `ROWS(INDEX(F>{1,2},1,0))`), still read twice;
- a `ROWS`/`COLUMNS` call with anything around it (`ROWS(F>50)+0`, `RAND()&ROWS(F>50)`);
- `ROW` and `COLUMN`, which #879 does not report.

## Proof

- `tests/engine/test_sizeOneValueFold.ts`: each shape against its LET form by answer and draws, the controls with main's
  answers. Run on main's `lookup.ts`, the first case goes red.
- A differential over generated `ROWS`/`COLUMNS` calls (an argument holding a literal- or text-start fold in each of a set
  of expressions, and arguments holding none, alone and inside `&RAND()`, `RAND()&`, `SUM` and `+0`) run on main and on
  this branch, each beside the same formula with its folds bound by LET in written order: every answer that changed
  equals its LET form, and no LET form holding a fold changed. `RANDBETWEEN` beside the fold shares its stream, so a
  draw out of order shows.
