# A calculated value at a criteria range place is one cell, as LET binds it (part of #228)

## Problem

`COUNTIF`, `SUMIF`, `AVERAGEIF`, `COUNTIFS`, `SUMIFS`, `AVERAGEIFS`, `MAXIFS` and `MINIFS` read a calculation that
answers one value at a range place (`ABS(2)`, `5`, `IF(TRUE,5)`, `RAND()`) as no cells at all: `COUNTIF(ABS(2),">0")`
was 0, `MAXIFS(A1,ABS(2),"<>")` `#VALUE!` (the sizes differ). The same value bound by `LET` is read as one cell, as a
one-cell array constant is: `LET(a,ABS(2),COUNTIF(a,">0"))` is 1. For a draw, `COUNTIF(RAND(),">0")` drew once and
counted nothing, where the `LET` form counts the drawn value.

The owner settled the open question on #228 (how a scalar criteria range is classified): as `LET` reads it.

## Rule

`getCriteriaRangeCells` (`src/engine/rangeReading.ts`), the reader every one of those functions' range places goes
through (`readCriteriaCells`), already evaluates a call that answers a table and reads its cells. It now does the same
for a text that names no area (`namesNoArea`): it resolves to a sheet but no cell or range, and it is no union. Its
value is read as a table, one value as a one-cell table, as the held value a `LET` name stands for is.

Kept as before:

- references and ranges (they name an area), tables, errors (the range-error check answers them first);
- a union (`(A1,A2)`), which stays no cells or `#VALUE!` as on main;
- a missing sheet, which `resolveSheetData` does not resolve, so the reader still throws `#REF!`.

A draw at the range place is drawn once: the evaluator's kept reading of it (`withComputedRanges`) answers the read.

## Proof

- `tests/engine/test_criteriaRangeValue.ts`: each function's row against its `LET` form, the draw count, the controls.
- A differential over generated criteria calls (every one of the eight functions, the value in each range place,
  several criteria, with a trailing draw) run on main and on this branch, each beside its `LET` form: every answer
  that changed equals its `LET` form.
