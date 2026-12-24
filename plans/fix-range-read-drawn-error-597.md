# fix: a range argument that draws keeps the error it is (#597)

## Problem

At a range place (COUNTIF's range, SUMIF's ranges, the IFS pairs, a lookup's table, COUNTBLANK, …) an argument is
evaluated ahead of the call for the error it is only when it answers alike again (`decidedAhead`). One that draws is
left to the call, and when it answers one value the range readers read it as no cells, so its error was lost:
`=SUMIF(IF(TRUE,1/0,RAND()),1)` answered 0 where `=SUMIF(IF(TRUE,1/0,ABS(1)),1)` is `#DIV/0!`.

## Approach (design B of the consult on #603)

Settle such an argument once, where the call reads it first, and write it into the call's arguments as what it read as.

- `src/engine/rangeErrorReads.ts` (pure): `settlesWhereRead` picks a range argument that calls RAND, RANDBETWEEN or
  RANDARRAY or hands one to a helper by name, is not decided ahead, and is no reference, union, table, root range chain
  (registry's token test) or text naming a missing sheet. `settledText` writes a settlement for the call.
- `src/engine/rangeSettlement.ts`: inside the evaluator's range-error check, in place order, a picked argument is settled
  only when `readsFirstAt` holds (every argument read before it is decided ahead and none is an error), so an earlier
  drawless error answers first with no draw (`MATCH(NA(),RAND(),0)`). It is decided once through `argumentReading`:
  - a reference its choice picks is handed to the call as that reference;
  - an error is the place's error, in the range-error order (`SUMIF(E,1,INDEX(S!A1:A2,99))` is E's error);
  - one other value is written in place as the operand reading as it (`writtenValue`); a blank element, a table or a
    choice left unsettled after its decision drew stays as written, on main's path.
- Settlement is per position: an earlier place written in place counts as decided, so `SUMIF(X,1,X)` draws once for
  each place it is written at. Every function passes this check (lookups, HAS, OFFSET, ANCHORARRAY, COUNTBLANK).

## Decisions

- A settled argument is evaluated once, as every other argument is and as the same argument drawing nothing is
  evaluated ahead; main never evaluated it, so a later draw in the cell follows one draw later where it draws.
- Nested calls: each written draw is called at most once at every depth (tested by counting RANDBETWEEN's calls).
- ROWS/COLUMNS of a drawing scalar choice now draw once, where main drew twice (a #228 case).

## Left out

- An argument read before the place that itself draws (`COUNTIFS(S!A1,RAND(),E,1)`, `XLOOKUP(RAND(),E,…)`): settling
  the place first would take the draws out of written order. Filed as #605.
- A LET at a range place that may answer a table or binds a draw is left to the readers, which drop its one error,
  drawless too. Filed as #607.
- A choice handing a draw by name that main decides ahead (`REDUCE(1,{100},RANDBETWEEN)`) keeps that path; #539
  (PR #580) moves it.

## Verification

- `tests/engine/test_rangeErrorReads.ts`: the #597 acceptance cases for the called, handed and bare draws across the
  criteria, lookup, HAS, OFFSET and ANCHORARRAY calls, the drawless control, precedence against later errors, no draw
  behind an earlier error, chart and Database branches with the shown chart unchanged, draws per written place, a
  choice whose condition draws, a drawless-parity table of picked values, the nesting bound, and the pure predicates.
- Differential against main over range-place calls × drawn arguments: every changed answer equals main's answer for
  the same formula with each draw replaced by the value it drew.
