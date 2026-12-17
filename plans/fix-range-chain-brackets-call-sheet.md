# fix: a sheet named among a call's arguments keeps no bracket in its range chain (part of #265)

## Problem

`=ROWS(($A2):CHOOSE(1,A6,Sheet2!F4:F1))` answered 1; the same formula without the redundant brackets answers 5, as
Excel does for both. rangeOperandBrackets.ts drops the brackets of a reference beside `:` unless the chain names a
sheet, because a qualified end carries its sheet over its neighbour (`Sheet2!A1:B2` puts B2 on Sheet2, `(Sheet2!A1):B2`
does not). It counted a sheet named anywhere in an operand, so a sheet among CHOOSE's arguments kept `($A2)`'s
brackets. Once the call was replaced by the reference it answers, the chain named no sheet, nothing wrote `($A2)` on
its sheet, and the evaluator read the bracketed chain wrongly.

## Scope

- Which operands keep a chain's brackets (rangeOperandBrackets.ts), and, in the evaluator, a blank cell a call
  answers in a chain naming a sheet, joined on its sheet like any reference (bare chains such as
  `=ROWS(Sheet2!A1:LET(x,Sheet2!A11,x))` change too).
- Brackets just after a closing bracket, with no space between, are a call's arguments (`LAMBDA(x,1/0)(A1)`) and are
  never dropped, in any chain; with a space they are an intersection operand, as on main.
- A sheet named among a call's arguments is ignored in one shape only, stated as what is permitted after three review
  rounds of excluding unsafe forms one at a time: a chain of exactly two plain operands (single cells, in brackets or not, or
  one call of CHOOSE, IF, IFS, SWITCH, INDEX, OFFSET or INDIRECT holding no other call, whose argument list ends it and
  is the whole operand, neither just after a closing bracket), one of them a call naming a sheet, standing as a whole
  argument of a call or as the whole formula, with no space in it, in a formula that calls no LET or LAMBDA. Every
  other chain keeps main's reading, safe ones included: a third operand, a spaced call (`CHOOSE (1,…)`), a group or
  intersection around it, a sheet mark before it (`Sheet2!(A1):(B2)`). Beside `:`,
  a blank cell IFERROR, IFNA or a nested OFFSET or INDIRECT reaches is read as a value, bracketed or not, so those keep
  main's reading here. For a name: defined names are written in
  before brackets are read, but a LET name is bound after, so its sheet is unknown then (`=LET(x,Sheet2!A1,SUM(x:(B2):IF(TRUE,Sheet2!C3)))`
  stays #VALUE!).
- Not here: a name bound to a reference on another sheet in a two-operand chain (`=LET(x,Sheet2!A1,SUM(x:(B2)))`
  reads B2 on Sheet2, as on main), for its own issue.
- Not here: #265's error precedence with redundant brackets (`=(1/0)-B2`, `=(FALSE-'My Sheet'!C5)-F5:F6`), a separate
  rule.

- Not here: rewriting a long chain of bracketed operands costs a reading of the chains per pair, as on main; chains of
  `(IF(1,A1,Sheet2!B1))` or of `+`-joined `(A1):B2` terms are as slow on main, for their own issue.

## Fix

Outside the permitted shape brackets go one pair at a time, as on main; within it every permitted chain's brackets are
dropped in one pass, last first, so a long formula of such chains is rewritten in one pass rather than once per chain
(review 9: the time grew with the cube of its length). A call operand does not count as naming a sheet for the bracket rule
(`carriesSheet`) in the permitted shape (`chainAsWritten`: two operands `isPlainOperand` accepts, one a call naming a
sheet, `standsAlone` as a whole argument or formula, in a formula `bindsNames` clears); in any other chain it counts, as
on main. The reference a call answers is
written in on its own sheet when the call is replaced (`joinedOnSheets`), with or without the brackets beside it.

That held for a call answering a cell with a value, but not for one answering a blank cell: the evaluator wrote that
cell into the formula directly (`blankChosenBy`), so `=SUM(LET(x,Sheet2!A11,x):B2)` read a range across two sheets as
a number, bracketed or not. In a chain naming a sheet, a blank cell a call answers is now joined as any reference is
(`joinedOnNamedSheets`, evaluator.ts), so the chain's sheets are checked. Elsewhere the blank cell is written in as
before; IFERROR, IFNA and LET beside `:` answer differently from the same chain written with references on main,
blank or not, and are left to their own issue.

## Tests

`tests/engine/test_rangeOperandBrackets.ts`:

- rewrites: brackets beside a call naming a sheet among its arguments go; those beside a reference naming a sheet stay;
- the issue's formula answers 5, and a call answering a reference on another sheet answers the same with or without
  the brackets;
- a call answering a blank cell on another sheet is #VALUE!, bracketed or not, and one on the chain's own sheet reads
  its range; Sheet2 holds different numbers, so a reference read on the wrong sheet shows;
- a generated property: two-operand chains of an own-sheet reference and a call (CHOOSE, IF, OFFSET) with a sheet
  perhaps among its arguments, each operand bracketed at random, answer as the chain without brackets;
- chains outside the permitted shape (after a sheet mark, a spaced call, a group, a third operand, an intersection)
  keep main's rewrite and answer.

Old against new over generated chains that also hold sheet-qualified references, values, errors and invocations: where
the rewrite differs from main's, every calculated answer in those cases equals main's. The permitted shape's corrected
answers are the issue's formula and the tests above.
