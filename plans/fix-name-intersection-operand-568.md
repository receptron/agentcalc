# fix: a defined name standing for a reference is an intersection operand beside a bracket (#568)

## Problem

On current main, three of the issue's four rows already answer as the reference written in (`=SUM(x B1:B3)`,
`=ROWS(x B1:B3)`, `=y A2:C2`). The fourth, `=SUM(x y)`, answered #REF!, as did `=x y` and `=SUM(x (y))`.

Defined names are written in one binding at a time, the latest first, so `y` is written in before `x`:
`SUM(x (Sheet1!$B$2))`. `substituteName` then reads any name followed by spaces and `(` as a call of that name, so
`x` became `((Sheet1!$A$1:$B$2))(Sheet1!$B$2)`, a reference called, which is #REF!. A typed `SUM(x (y))` took the same
path. The bare order (`SUM(y x)`) and a bracketed first name (`SUM((x) y)`) already answered 5.

## Change

A defined name whose definition is a reference (`isSoleReference`, its brackets dropped) is bound with
`standsForReference`. Such a name, spaced from the bracket after it, is written in as an operand, so the space is read
as the intersection operator. With the bracket touching the name (`x(1)`) it is still a call, #REF! as before. A name spelled as a function (`keepsCalls`, such as a name `INDEX`) keeps its call, as `test_definedNames.ts`
requires. Only a reference on the sheet's grid counts: a definition such as `=ATAN2` is a function's name, not a cell
past the last column. A range written with spaces beside its colon (`=A1 : B2`) is not recognised as a reference and
keeps the spaced call, #REF! as on main. A name
standing for a LAMBDA, a value or a union keeps the spaced call (`f (2)` is still 3). LET-bound names are not changed:
a LET-bound reference is not read as an intersection operand at all on main (`LET(z,A1:B2,SUM(z B2))` is #ERROR!), a
separate defect.

## Verification

- `tests/engine/test_nameIntersectionOperand.ts`: the forms answer as the reference written in their place (chained
  and bracketed definitions included); a touching call, a LAMBDA name and a value name answer as before; the pure
  `substituteName` rule both ways. The intersection tests fail on main; the others guard the unchanged forms.
- Old-vs-new run over generated formulas (names standing for a range, a cell, another name, a bracketed reference, a
  column, a value, a LAMBDA, a union and an OFFSET call; no space or spaces; a bracketed or bare right operand; under
  several readers): every formula that changed has a reference name followed by spaces and a bracket, either written
  so or after its neighbour was written in; each changed answer equals the reference written in its place, except a
  bracketed list of constants (`x (2,3)`), where both readings answer the formula's text and differ only in brackets.
