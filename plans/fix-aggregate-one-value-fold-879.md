# AGGREGATE binds an argument holding a one-value fold as LET binds it (part of #879)

## Problem

`AGGREGATE`'s reference form read an argument holding a one-value fold (`REDUCE(1,{100},RANDBETWEEN)`, oneValueFolds.ts)
more than once: `=AGGREGATE(9,6,IF(REDUCE(1,{100},RANDBETWEEN)>50,1,4))` drew the fold twice and answered from the later
draw, where `=LET(b,IF(REDUCE(1,{100},RANDBETWEEN)>50,1,4),AGGREGATE(9,6,b))` draws it once. `drawnPlan` binds a
drawing argument only where every draw is written as a call, and turns away an argument that hands a callback, so the
fold's `RANDBETWEEN` handed by name kept it off the plan.

## Rule

`drawnPlan` (`src/engine/aggregateDrawnValues.ts`) now also binds an argument where `isBoundFold` permits it, and only
there:

- it holds at least one one-value fold, each stepping through a literal or a well-formed array constant of literals
  (`foldsReadNoCell`): a fold over a range or a cell reads cells and keeps main's reading, as #945 leaves a cell read;
- with each fold written as `ABS(0)`, a call answering one value alike (`withoutOneValueFolds` with a stand-in), the
  argument is a bound value (`isBoundValue`): it answers alike, reads no cell, calls only value-category built-ins and
  is written in permitted tokens.

- the call is the cell's whole formula (`isCellFormula`) and, as written there, draws nothing outside its one-value folds
  (`drawsOnlyInFolds`). The evaluator may decide a drawing choice ahead and hand the call the reference it reached
  (`IF(R>50,A1,A2)` arrives as `A2`), so the arguments alone cannot show a draw; the call as written can. Any other draw
  in the call, or anything around the call, keeps main's plan;
- every draw keeps its written order (`foldsKeepOrder`): no argument holds a value the evaluator calculated ahead of
  the call (`holdsValue`), neither leading argument may draw (a fold there is read on one side of the plan or the
  other), and every other argument that may draw (`answersAlikeOnce` fails, or it hands a callback, such as
  `ISNUMBER(F)`) is planned too. Otherwise no fold is bound and the plan is main's.

A fold-bound argument is not also a drawing candidate, so a fold whose callback is bracketed (`(RANDBETWEEN)`), which
the draw scan reads as a draw, does not veto the rest of the plan.

Such an argument has no effect but its value and its fold's draws, which LET binding it takes once, ahead of the call, in
written order beside the other planned arguments. The binding is of the whole argument, as the plan binds any drawing
argument, so a second fold in a branch (`IF(F>50,F,0)`) is drawn only where that branch is read.

## Left as on main

- an argument reading a cell (`A1+F`), a fold over a range or cell, and a call outside the value categories
  (`ISNUMBER(F)`), as #945 leaves them;
- functions 14–19, untouched by the plan.

- a call holding any draw outside its folds (`AGGREGATE(9,6,F,R*10)`, drawing options, a drawing choice), and a call with
  anything around it (`AGGREGATE(9,6,F)+0`).

The other shapes of #879 (ROWS/COLUMNS, a cell start, scalar draws beside the fold, a fold beside a table) are separate.

## Proof

- `tests/engine/test_aggregateOneValueFold.ts`: each shape against its LET form by answer and draws, the controls with
  main's answers, the pure predicates both ways.
- A differential over generated `AGGREGATE` calls (literal and calculated function numbers, plain and drawing options,
  a fold-holding argument in each place, alone, twice and beside a range, a `RAND` or `RANDBETWEEN` draw, a bound value,
  a plain value, a bracketed fold and arguments that veto the plan), each the cell's whole formula, run on main and on this branch, each beside the LET
  form binding every drawing argument in written order: every answer that changed equals its LET form, and no LET form
  changed. `RANDBETWEEN` shares the fold's stream, so a swapped order shows; RAND answers its own script.
