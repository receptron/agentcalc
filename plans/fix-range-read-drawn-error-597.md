# fix: a range argument that draws keeps the error it is (#597)

## Problem

At a range place (COUNTIF's range, SUMIF's ranges, the IFS pairs, a lookup's table, COUNTBLANK, …) an argument is
evaluated ahead of the call for the error it is only when it answers alike again (`decidedAhead`). One that draws is
left to the call, and when it answers one value the range readers read it as no cells, so its error was lost:
`=SUMIF(IF(TRUE,1/0,RAND()),1)` answered 0 where `=SUMIF(IF(TRUE,1/0,ABS(1)),1)` is `#DIV/0!`.

## Approach (design B of the consult on #603)

Settle such an argument once, where the call reads it first, and write it into the call's arguments as what it read as.

- `src/engine/rangeErrorReads.ts` (pure): `settlesWhereRead` picks a range argument that calls RAND, RANDBETWEEN or
  RANDARRAY or hands one to a helper by name, is not decided ahead only for its draws (`alikeBesideDraws`: a clock or
  an unknown name keeps main's path), and is no reference, union, table, root range chain
  (registry's token test) or text naming a sheet (the readers inspect its qualifiers). `settledText` writes a
  settlement for the call.
- `src/engine/rangeSettlement.ts`: inside the evaluator's range-error check, in place order, a picked argument is settled
  only when `readsFirstAt` holds: every argument before it, criteria included, is decided ahead (no draw, no clock) and
  names only built-ins answering alike and drawing no chart (no Database call) or names a LET or LAMBDA in it binds,
  and every one the call reads as one value before it (a lookup's value) answers no table; such an earlier one that
  is an error is the call's answer, read once (`earlierValueError`). So an earlier drawless error answers first with no draw (`MATCH(NA(),RAND(),0)`).
  Such an earlier argument is evaluated once for all the checks, its value kept for the call (`errorReadOnce`) when it
  is no error or table, drew nothing and names only pure functions (`callsOnlyPureFunctions`). The place is decided once through `decidedReading`, `argumentReading` with every choice read
  as decided (the classification that reads back a whole choice whose deciding evaluated a range would decide again):
  - a reference its choice picks is handed to the call as that reference;
  - an error is the place's error, in the range-error order (`SUMIF(E,1,INDEX(S!A1:A2,99))` is E's error);
  - an operand left after the decision is handed over when it is a reference, range chain or one whole reference
    call, else evaluated once;
  - one other value is written in place as the operand reading as it (`writtenValue`); a blank element or a table
    stays as written, on main's path.
- Settlement is per position: an earlier place written in place counts as decided, so `SUMIF(X,1,X)` draws once for
  each place it is written at. Every function's call passes this check (lookups, HAS, OFFSET, ANCHORARRAY, COUNTBLANK).
- Settlement is permitted only there. An OFFSET whose reference is resolved ahead of evaluation (the text rewrite,
  direct reference consumers) keeps main's path.

## Decisions

- A settled argument is evaluated once, as every other argument is and as the same argument drawing nothing is
  evaluated ahead; main never evaluated it, so a later draw in the cell follows one draw later where it draws.
- Nested calls of settled arguments: each written draw is called once at every depth (tested by counting
  RANDBETWEEN's calls). Arguments left to the readers (a table, `INDEX` of one) keep main's counts.
- ROWS/COLUMNS of a drawing scalar choice now draw once, where main drew twice (a #228 case).

## Left out

- An argument read before the place that is not decided ahead (a draw or a clock: `COUNTIFS(S!A1,RAND(),E,1)`,
  `XLOOKUP(TODAY(),E,…)`) or names a chart or Database call: settling the place first would take the draws out of
  written order or calculate the chart again. Filed as #605.
- A call lifted over an array (`COUNTIF(IF(TRUE,1/0,RAND()),{1;2})`): each element's call is calculated anew from the
  same text, so settling there would draw once per element. Inside such elements (`insideElements`, elementCalls.ts)
  the place keeps main's path. Filed as #628.
- A name a LET or LAMBDA binds that is spelled as a built-in chart, Database call or draw counts as that call: it may be
  called before its binding (`LET(x,SPARKLINE(…),SPARKLINE,1,x)`).
- OFFSET of a drawing calculation resolved ahead of evaluation answers `#VALUE!` without drawing, as on main. Filed
  as #616.
- A drawing argument naming a sheet (an error literal is no sheet): main reads a one-value calculation naming another sheet as `#REF!`, drawless
  too, and writing the value in place would change that. Filed as #612.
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
