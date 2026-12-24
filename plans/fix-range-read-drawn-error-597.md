# fix: a range argument that may draw keeps the error it is (#597)

## Problem

At a range place (COUNTIF's range, SUMIF's ranges, the IFS pairs, a lookup's table, COUNTBLANK, …) an argument is
evaluated ahead of the call for the error it is only when it answers alike again (`decidedAhead`). One that may draw is
left to the call, and when it answers one value the range readers read it as no cells, so its error was lost:
`=SUMIF(IF(TRUE,1/0,RAND()),1)` answered 0 where `=SUMIF(IF(TRUE,1/0,ABS(1)),1)` is `#DIV/0!`.

## Approach (option C of #580's design consult)

Propagate the error at the actual range read rather than reading the argument ahead with its draws rewound.

- `src/engine/rangeErrorReads.ts` (pure): `errorReadKeys` picks, from the first range place that is no reference, union
  or table and is not decided ahead, every range place that is no reference, union or table. Places after the first
  such one wait for the reading too, so an error written or calculated there (`SUMIF(E,1,NA())`, `SUMIF(E,1,#N/A)`)
  does not come before the drawing place's error: left-to-right precedence.
- The evaluator skips the ahead check for those places and hands their keys to `withComputedRanges`. The reference
  readers (numeric, raw, blank-keeping, filled, criteria) evaluate such a text once per call before reading it and fail
  with its error when it is one; otherwise they read it as before. The value is kept for the error check only, never
  for the call's reading, so a chart, a Database function or a callback beside it needs no exclusion.
- `checksErrorWhereRead` also checks a branch of a picked argument that is no reference: COUNTBLANK decides a choice
  in place before reading it (`IF(RAND()>2,1,#N/A)` read as `#N/A`).

## Decisions

- Such an argument is now evaluated once by the call, as every other argument is and as the same argument drawing
  nothing is evaluated ahead; main never evaluated it, so a later draw in the cell follows one draw later where the
  argument draws and answers no error. Evaluated once per call however often the call reads it (`SUMIF(E,1,E)`).
- A text answering a table keeps its path (the readers evaluate it already), as do an argument naming a reference and a
  range chain ending at a call (`A1:SQRT(-RAND())`, valueCallRangeEnd.ts), which is read as a range.
- Nested calls: each level evaluates its argument once, so the draws grow at most linearly with depth (tested by
  counting RANDBETWEEN's calls, not a trailing RAND).

## Left out

- A choice handing a draw to a helper by name (`REDUCE(1,{100},RANDBETWEEN)`) is still decided ahead as main does;
  #539 (PR #580) moves it to this path.
- `ROWS`/`COLUMNS` of a drawing choice draw twice on main and here (the decision probe and the reading), a #228 case.

## Verification

- `tests/engine/test_rangeErrorReads.ts`: the #597 acceptance cases for the called, handed and bare draws, the drawless
  control, precedence, chart and Database branches with the shown chart unchanged, one evaluation per call, the
  nesting bound, and the pure predicates in both directions. Red on main.
- Differential against main over range-place calls × drawn arguments: every difference is a new error equal to the
  drawless form's, or exactly one draw earlier for the cell's next draw.
