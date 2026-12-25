# fix: a drawn table answers its own error before a later range error (part of #228)

## Problem

A range argument that draws (`RANDARRAY(0)`, `IF(RAND()<2,RANDARRAY(0))`) is not evaluated ahead of its call, so a
later range place's error answered first and the table never drew: `SUMIF(RANDARRAY(0),1,#REF!)` and
`XLOOKUP(1,RANDARRAY(0),#REF!)` were `#REF!` with no draw, where the table bound by `LET` answers `#CALC!` after its draw.
This is part of the third prerequisite Codex set for PR #586 (counting unseeded SAMPLE, RANDOM.DRAW and LHS as draws).

## Decision (Codex design consult on #228, issuecomment-8058742994; narrowed in review rounds 1-3)

- A drawn table (`drawnTable.ts` `isDrawnTable`), stated as what is permitted: a text that calls a drawing function,
  hands no function by name, writes no error, calls no OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY, IFERROR, IFNA, SAMPLE,
  LHS or RANDOM.DRAW,
  and writes no cell, range, sheet or defined name and calls no LET or LAMBDA (`drawnChoiceText.ts`
  `answersNoReference`). Nothing in it can be a reference, so its whole
  value, calculated once, is all a reader takes from it.
- Which calls (`evaluator.ts` `deferredReadingOf`): the cell's whole formula written with no defined name or table
  (`EvaluatorContext.rootFormula`, as a part of a formula may hold a rewrite of a draw), unchanged by its reference
  calls' resolution, whose every argument that draws or samples (SAMPLE, LHS, RANDOM.DRAW, called or handed by name,
  seeded or not, until #586) is a drawn table at a range place (`rangeArguments.ts` `drawsOnlyInRangeTables`). A call
  lifted over an array key or criterion (`XLOOKUP({1;2},RANDARRAY(0),#REF!)`) is read element by element as on main.
  A formula the evaluator rewrites before reading it (`ISOMITTED` answered, a function value written, as in
  `SUMIF(RANDARRAY(0),ISOMITTED(1),#REF!)`) is no longer the cell's formula as written and reads as on main; so does
  a call that fails before its range scan (a missing sheet probed in a choice).
- A deferred table is read as LET binds it (`let-lambda.ts` `shapedValueOf`), so a one-cell table whose element is an
  error is read once. A draw anywhere
  else (a lookup key, a criterion, a reference call resolved ahead, a draw handed by name) leaves the call as on main,
  rejecting some calls that would be safe, on purpose: each of those needs its own ordering (#704).
- Range places (`rangeArguments.ts` `errorAtRangeArgument`): in such a call, a range place before the first range
  error whose argument is a drawn table left to the call (not decided ahead, known sheets only) is read only when that
  later error exists, since the call is then never run; an earlier range place left unread that is no drawn table
  (`NOW()/0`) leaves the call as on main. The arguments before the error are read in written order,
  each deferred one and each argument read as one value, and the first error answers, else the later one; later
  deferred ones are not read. With no later range error nothing changes.

## Out of scope

- OFFSET's and ANCHORARRAY's base, a drawing key or criterion, a later reference call that draws: #704.
- A later range error found only by calculating (`SUMIF(RANDARRAY(2),1,IF(RAND()<2,1/0))` is 0, `#DIV/0!` bound by
  LET): #690.
- A drawing argument that writes a cell or range (`SUMIF(IF(SUM(A1:A2)*0+RAND()<0.5,NA(),RANDARRAY(0)),1,#REF!)`): #698.
- Seeded and unseeded SAMPLE, RANDOM.DRAW and LHS keep main's reading (decided ahead); #586 changes that.

## Verification

- `tests/engine/test_drawnTableErrorFirst.ts`: each drawn table in SUMIF and XLOOKUP beside its LET form (answer and
  draws), and AVERAGEIF, LOOKUP and COUNTIFS; written-order rows; calls outside the rule pinned at main's answer and
  draws; controls with no later error; seeded controls, with a trailing RANDBETWEEN showing they take nothing from the
  cell's stream.
