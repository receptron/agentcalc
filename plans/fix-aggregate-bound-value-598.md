# AGGREGATE binds a calculated value as LET binds it (part of #598)

## Problem

`AGGREGATE`'s reference form (functions 1–13) hands a calculated argument that draws nothing to the function it
delegates to as written. That function then reads a text or logical the argument answers as one written in its own
call: `SUM` counts `"2"`, `COUNT` counts `TRUE`, and a text that is no number is `#VALUE!`. The same argument bound
by `LET` is read as a bound value, which counts only numbers. With A1:A2 holding 1 and 11:

| formula                                     | main      | bound by `LET` |
| ------------------------------------------- | --------- | -------------- |
| `AGGREGATE(9,4,A1:A2,IFERROR(GCD(1,),"2"))` | 14        | 12             |
| `AGGREGATE(9,4,A1:A2,IF(TRUE,"x"))`         | `#VALUE!` | 12             |
| `AGGREGATE(2,4,A1:A2,IF(TRUE,TRUE))`        | 3         | 2              |
| `AGGREGATE(3,4,A1:A2,IF(TRUE,""))`          | 2         | 3              |

The owner settled the open question on #598: these answer as the `LET` form does.

## Rule

`drawnPlan` (`src/engine/aggregateDrawnValues.ts`) already binds each drawing argument that can answer only a value,
holding its value ahead of the call in written order (`aggregateHandler`). It now also binds each argument that
`isBoundValue` permits, and only those:

- it is a call (`mayAnswerReference`) and not a sole reference: a plain value written in the call is still refused
  with `#VALUE!` (`AGGREGATE(9,4,A1:A2,2)`, `"2"`, `A1&""`), as Excel's recorded answers have it;
- it answers alike when read again (`evaluatesAlike` with built-ins only): no draw, clock call (`NOW`, `TODAY`) or workbook function;
- it is within Excel's nesting limit, hands no callback and calls only kept built-ins (no Database function);
- it reads no cell and can answer only a value (`readsNoCell`): outside a range, spill, sheet, union or callable choice,
  every name it writes is a logical word or a call of a built-in in a category that reads no cell it is not handed
  (Mathematical, Text, Logical, Statistical, Engineering, Financial, Date & Time), and no reference,
  `INDIRECT` or chart; for one `LET` call, each part with its names read as values, and no union. The rule lists what
  is permitted, so Information (`CELL("contents")`, `INFO`, `ISREF`, `T`), Lookup & Reference (`CHOOSE`, `INDEX`),
  Database and uncategorised functions are turned away, some of them safe, by choice. The text must also be written only in tokens a value-only scan accounts for
  (`writesOnlyPermittedTokens`): spaces, strings, numbers ending where no name could run on, operators, and names that
  are calls, logical words or (in a `LET`) local names of letters alone. A fragment the name scan skips (`1B2`, `.B2`,
  `$B2`, `TRUE$B2`, `[B2]`, `1E5`) is turned away. These calls may read the clock (a yearless date text such as
  `YEAR("July 20")` takes the current year). That is accepted by decision, rollover included: a calculation crossing
  New Year between the read-ahead and the call may answer another year than main did, as it may between any two
  readings on main.

Such an argument has no effect but its value: it reads no cell, so binding it ahead of the options and the other
arguments decides no spill and no other cell's answer. A failing call in it now reports its diagnostic in written
order, as `LET` binding it does.

Where the function number is written as digits naming functions 1–13 (`9`, not `9+0` or a cell), the form is known from
the text, so the planned arguments (drawn ones included) are bound before the options are read, as `LET` binding them
does: options that draw (`4+0*RAND()`) or are invalid no longer come first. A calculated function number, or one
naming 14–19, reads the numbers first as before. The values bound are held in the handler's own frame and released in `finally`, so an
AGGREGATE in a cell chain holds no more frames per cell than on main (`test_cellChainDepth.ts` pins each path).

These places are found first, so a drawing argument beside one (`AGGREGATE(9,4,LET(x,"2",x),IF(RAND()<2,"3"))`) is no
longer turned away because the bound `LET`'s local name reads as a possible callback: both are bound, as `LET` binds
them.

Functions 14–19 are untouched.

## Left as on main

- a choice that writes a reference beside its value (`IF(TRUE,"",A1)`), which `LET` resolves as a reference first;
- a text calling an unknown function or a call the evaluator refuses for its count (`IFERROR(RAND(1),"2")`), which
  the draw check reads as before;
- a chart in the argument (`IF(TRUE,SPARKLINE({1,2}))`);
- a calculation reading a cell (`ABS(A1)&""`, `ISERROR(B2)`): read after the options, it may lose a spill the `LET`
  form wins, so it keeps main's reading.

## Proof

- `tests/engine/test_aggregateBoundValue.ts`: each row against its `LET` form, the controls, `isBoundValue` both ways.
- A differential over generated `AGGREGATE` calls (functions 1–7, 9, 10, 12; options 0, 3, 4, 6; the argument in
  each place, alone and twice) run on main and on this branch, each beside its `LET` form: every answer that changed
  now equals its `LET` form, and no `LET` form changed.
