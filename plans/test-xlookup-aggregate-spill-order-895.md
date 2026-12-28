# test: XLOOKUP's competing spills lay out alike alone and under an aggregate (#895)

## Problem

On a0eda69f8, with C1 = `=SEQUENCE(2)` and B2 = `=SEQUENCE(1,2,10)` competing for C2, `=XLOOKUP(2,D1,D1,IFNA(B2,0),IFERROR(C1,0))`
and `=SUM(…)` of it read the fallback and the match mode in different orders, so the spills laid out differently and
the answer changed from 10 to 40.

## Finding

Fixed on main by #890 (merge 8d29eafef): its pick searches the arguments the evaluator hands the call alone, and the
call evaluated after a declined pick takes that handing. At e8c7c6eb8 (its first parent) the grids differ; at 8d29eafef
and on main they agree for every aggregate and reader.

## Change

Test only: `tests/engine/test_xlookupAggregateSpillOrder.ts` pins, for the fallback and mode written bare, through
`IFNA`/`IFERROR`, `IF(TRUE,…)` and `LET`, that every listed aggregate and reader lays out B1:D2 as the call alone does,
and that the aggregates keeping a one value's value (`SUM`, `AVERAGE`, `MIN`, `MAX`, `PRODUCT`) answer the call's value;
`COUNT`, `COUNTA`, `ROWS` and `ISREF` are compared on the grid only.
