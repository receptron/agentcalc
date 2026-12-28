# fix: an INDEX picking a blank cell by a drawn position keeps the blank (part of #809)

## Problem

`=ISBLANK(INDEX(A1:A2,1+0*RAND()))` with A1 blank is FALSE, where the position bound by `LET` gives TRUE. An INDEX
whose position draws is not resolved to its reference ahead (it does not answer alike when calculated again), so
INDEX's own handler answers the cell, and it read a blank referenced cell as the sheet's value 0. Every reader of a
passed blank then saw 0: ISBLANK FALSE, ISNUMBER TRUE, `&"x"` gave `0x`, COUNT 1, LEN 1.

## Fix

- INDEX's one-cell pick of a written reference answers its blank cell as a blank element, as VLOOKUP and HLOOKUP
  already do (`foundCell` in functions/lookup.ts). A pick from a value or a call's table is unchanged; a pick of
  several cells stays a table.

## Scope

- Left out, open in #809, each answering as the `LET`-bound position does:
  - COUNTA and COUNTBLANK over such a pick read it through the aggregate argument path, which counts the blank as
    filled.
  - A pick of several cells (a whole row or column of a two-column area) reads its blank cells as 0.
  - An INDEX inside a comparison or join that an outer call lifts over (`IF(INDEX(…,2+0*RAND())="",…)`) is read
    twice, its position drawn each time; now that the blank is kept, the branch it picks can take a later draw.
  - A drawn scalar position beside an array position (`INDEX(A10:B11,1+INT(2*RAND()),{1,2})`) is drawn per element.
- A drawn pick handed on to MAP, SORT or HSTACK keeps its blank (as the `LET` form does), where the literal position
  and the cell itself read as 0 there.

## Verification

- `tests/engine/test_isBlankDrawnIndex.ts`: drawn picks (one and two positions, area number, union, a zero column position)
  under ISBLANK, ISNUMBER, a join, a join through IF and the cell itself, each from one draw; the `LET` form; a filled
  cell and an array element read as before. Red on main.
- `tests/engine/test_indexScalar.ts`: a value INDEX picks from at a drawn position, with A1 blank, reads as that value.
- A differential run of main against this branch over INDEX picks of A10:A11, A11:B12, A10:B11, a union and Sheet2
  (literal, LET and drawn positions) under value, IS-, join, aggregate, lookup, LET and MAP readers: every changed
  answer is a drawn-position form and equals the same formula with the position written as a literal, except where
  the pick is handed on (MAP, SORT, HSTACK), which keep the blank as LET does. Outside that set, a pick from a
  reference a call answers (`INDEX(IF(TRUE,A10:A11),2)`) also keeps its blank now, with a literal position.
