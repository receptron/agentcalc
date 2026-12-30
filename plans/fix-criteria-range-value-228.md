# A calculated value at a criteria range place is one cell, as LET binds it (part of #228)

## Problem

`COUNTIF`, `SUMIF`, `AVERAGEIF`, `COUNTIFS`, `SUMIFS`, `AVERAGEIFS`, `MAXIFS` and `MINIFS` read a calculation that
answers one value at a range place (`ABS(2)`, `5`, `IF(TRUE,5)`, `RAND()`) as no cells at all: `COUNTIF(ABS(2),">0")`
was 0, `MAXIFS(A1,ABS(2),"<>")` `#VALUE!` (the sizes differ). The same value bound by `LET` is read as one cell, as a
one-cell array constant is: `LET(a,ABS(2),COUNTIF(a,">0"))` is 1. For a draw, `COUNTIF(RAND(),">0")` drew once and
counted nothing, where the `LET` form counts the drawn value.

The owner settled the open question on #228 (how a scalar criteria range is classified): as `LET` reads it.

## Rule

`wholeCells` (`src/engine/functions/criteriaRows.ts`), the reader every one of those functions' range places goes
through (`readCriteriaCells`, `readCriteriaRange`), reads a calculated value (`isCalculatedValue`,
`src/engine/criteriaRangeValue.ts`) as the table its value is, one value as a one-cell table, as the held value a
`LET` name stands for is. The rule lists what is permitted: literals, operators, logical words and calls of built-ins
in a category that reads no cell it is not handed (`isValueCategoryCall`, `src/engine/valueCategories.ts`: Mathematical,
Text, Logical, Statistical, Engineering, Financial, Date & Time), answering alike, with no range, spill, sheet or error
sign, no union and no table, and written only in tokens the permitted-token scan accounts for
(`writesOnlyPermittedTokens`, shared with AGGREGATE's bound values), so a fragment the name scan skips (`1B2`, `.B2`,
`[A1]`, a call straight after a string) is turned away. Anything else is read as a reference, as before.

Kept as before:

- references and ranges, tables, errors (the range-error check answers them first), unions, a missing sheet's `#REF!`;
- a calculation that reads a cell (`A1+0`), or calls an Information, Lookup & Reference, Database or uncategorised
  function (`CELL("row")`, `INDEX`), some of them safe, by choice.

A draw at the range place is drawn once: the evaluator's kept reading of it hands the call its value, which is then
read as one cell. A `LAMBDA` call drawing the value answers as its `LET` form too. This holds for a drawn value that
reads a cell (`A1+RAND()`) or calls a function outside the value categories: the evaluator read it ahead on main too,
reading the same cells and drawing once, so no new read happens; only how its value counts changes, to `LET`'s
answer. A settled draw may be written with an exponent (`3e-8`), so the token scan reads one.

Left open, unchanged from main: a drawn value an array criteria lifts element by element
(`COUNTIF(RAND(),{">0","<0"})` reads no draw), a drawn sum range after a drawn criteria (`SUMIF(A1,RAND(),RAND())`),
and a failing call's diagnostic at a range place (`COUNTIF(ABS(),1)` reports the propagated error).

Left open: `COUNTIFS(RAND(),1,LET(x,RAND(),x/0),1)` now reads the drawn `LET`'s error as a cell holding it (0), where
`LET` answers `#DIV/0!` and main answered `#VALUE!`; the drawn-range reading of a `LET` error is its own work.

## Proof

- `tests/engine/test_criteriaRangeValue.ts`: each function's row against its `LET` form, the draw count, the controls.
- A differential over generated criteria calls (every one of the eight functions, the value in each range place,
  several criteria, with a trailing draw) run on main and on this branch, each beside its `LET` form: every answer
  that changed equals its `LET` form.
