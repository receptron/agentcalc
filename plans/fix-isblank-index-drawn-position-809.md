# fix: an INDEX picking a blank cell by a drawn position keeps the blank (part of #809)

## Problem

`=ISBLANK(INDEX(A1:A2,1+0*RAND()))` with A1 blank is FALSE, where the position bound by `LET` gives TRUE. An INDEX
whose position draws is not resolved to its reference ahead (it does not answer alike when calculated again), so
INDEX's own handler answers the cell, and it read a blank referenced cell as the sheet's value 0. Every reader of a
passed blank then saw 0: ISBLANK FALSE, ISNUMBER TRUE, `&"x"` gave `0x`, COUNT 1, LEN 1.

## Fix

- INDEX's one-cell pick of a referenced table answers its blank cell as a blank element, as VLOOKUP and HLOOKUP
  already do (`foundCell` in functions/lookup.ts). A pick from a call's table is unchanged; a pick of several cells
  stays a table.

## Scope

- Left out: COUNTA and COUNTBLANK over such an INDEX read it through the aggregate argument path, which still counts
  the blank as filled; the `LET`-bound position reads the same way, so the two forms agree. They stay open in #809.

## Verification

- `tests/engine/test_isBlankDrawnIndex.ts`: drawn picks (one and two positions, area number, union, whole row)
  under ISBLANK, ISNUMBER, a join, a join through IF and the cell itself, each from one draw; the `LET` form; a filled
  cell and an array element read as before. Red on main.
- A differential run of main against this branch over INDEX picks (literal, LET and drawn positions) under readers
  (values, IS-functions, joins, aggregates, lookups, LET, MAP): every changed answer is a drawn-position form and
  equals the same formula with the position written as a literal.
