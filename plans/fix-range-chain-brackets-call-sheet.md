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
- Brackets just after a closing bracket are a call's arguments (`LAMBDA(x,1/0)(A1)`) and are never dropped, in any chain.
- A sheet named among a call's arguments is ignored only in a chain whose every operand is plain (cells, in brackets
  or not, or one call of CHOOSE, IF, IFS, SWITCH, INDEX, OFFSET or INDIRECT holding no other call, whose argument list
  ends it and is the whole operand, neither just after a closing bracket), in a formula that calls no LET or LAMBDA, with
  no intersection beside the chain; a whole row or column, a row number, a LET name, an invocation, any other call, a
  call holding one, or an intersection is read only after brackets are. A call is recognised with spaces before its
  argument list (`OFFSET (A11,0,0)`), as the evaluator reads it. Beside `:`,
  a blank cell IFERROR, IFNA or a nested OFFSET or INDIRECT reaches is read as a value, bracketed or not, so those keep
  main's reading here. For a name: defined names are written in
  before brackets are read, but a LET name is bound after, so its sheet is unknown then (`=LET(x,Sheet2!A1,SUM(x:(B2):IF(TRUE,Sheet2!C3)))`
  stays #VALUE!).
- Not here: a name bound to a reference on another sheet in a two-operand chain (`=LET(x,Sheet2!A1,SUM(x:(B2)))`
  reads B2 on Sheet2, as on main), for its own issue.
- Not here: #265's error precedence with redundant brackets (`=(1/0)-B2`, `=(FALSE-'My Sheet'!C5)-F5:F6`), a separate
  rule.

## Fix

Brackets go a chain at a time: the first chain's droppable operands are dropped together while each leaves that chain's
decisions as they were (plain, naming no sheet, holding no other droppable operand); otherwise one pair at a time. Old
against new over generated chains: identical to one pair at a time, and a long chain of bracketed operands costs one
reading of the chains rather than one per pair.

A call operand does not count as naming a sheet for the bracket rule (`carriesSheet`) in a chain whose every operand is plain (`isPlainOperand`: cells, or one call `isPlainCall` permits, neither just after a closing bracket) of a formula calling no LET or LAMBDA (`bindsNames`); in any other chain it counts, as on main. The reference a call answers is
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
- a generated property: chains of own-sheet references and calls (CHOOSE, IF, OFFSET) with a sheet perhaps among their
  arguments, each operand bracketed at random, answer as the chain without brackets.

Old against new over generated chains that also hold sheet-qualified references, values and errors, three seeds: every
answer that changed now equals the same formula's answer without the brackets; none moved away from it.
