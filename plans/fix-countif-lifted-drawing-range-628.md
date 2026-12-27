# fix: a COUNTIF over written criteria loses its drawing range's error (#628)

## Problem

`=COUNTIF(IF(RAND()<0.4,1/0,1),{1;2})` is taken element by element over its criteria, and each element's call reads the
range again. #603 leaves such a call on main's path, so the range is read without its error and draws nothing:
`{0;0}` where the drawless form `=COUNTIF(IF(TRUE,1/0,0.25),{1;2})` answers `#DIV/0!` per element.

## Scope

COUNTIF only, through the existing rewrite before a call is taken element by element (`OVER_ARRAY_CALLS` in
`evaluator.ts`, beside MATCH's match type and INDEX's area). The rewrite applies when all of these hold:

- two arguments; the criteria a written array constant of more than one element, lifted; the range not lifted;
- the call is not itself evaluated for an element of another lifted call (`insideElements`);
- the range is a whole `IF` with three arguments that calls `RAND()`, deciding on a written `TRUE`/`FALSE` or one
  comparison, every operand a scalar calculation (numbers, written errors, `NA()`, arithmetic, brackets, `RAND()`).

Such a range answers one number, logical or error whatever it draws, so it is evaluated once and written as that
value: `COUNTIF(#DIV/0!,{1;2})` then spreads the error to every element.

Left as before: any other range (a reference in an arm, a table, another drawing function, a calculated decider), any
other criteria (`SORT({1;2})`, `{1;2}+RAND()`, a single element), and other lifted calls (COUNTIFS, SUMIFS, XLOOKUP,
XMATCH). A general settlement per lifted call and place is the owner's decision.

## Intended change in draws

A choice that answers a value now draws once where main drew nothing:
`=COUNTIF(IF(RAND()<0,1/0,1),{1;2})` stays `{0;0}` with one draw, as deciding the choice takes the draw whichever way it
falls.

## Tests

- `tests/engine/test_arrayCountIfRange.ts`: the grammar in both directions, and the rewrite's conditions.
- `tests/engine/test_rangeErrorReads.ts`: answers equal to the drawless form with the first draw substituted, one draw;
  the drawless-decider case with none; other ranges and criteria pinned at main's answers and draws.
