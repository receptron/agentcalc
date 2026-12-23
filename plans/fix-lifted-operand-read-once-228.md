# fix: a one-cell call operand, and MATCH's text or logical match type, are calculated once per call (#228, step 6)

## Problem

`evaluateCallOverArrays` (arrayEvaluation.ts) calculates each array operand of a call to a function taking one value,
to decide whether the call is taken element by element. When there is no range and every operand is one cell, it
returned null and the call read its arguments as written, so a call operand was calculated again:
`=ROMAN(499,RANDARRAY(1,1,0,4,TRUE))` drew twice and answered from the second draw, and `LET(x,RAND(),INT(x*5))` as
the form drew twice too. `matchCallOverArray` (arrayMatchType.ts) rewrote only a numeric match type; a text or logical
one (`CONCAT("1")`, `TEXT(RAND(),"0")`, `LET(x,1,x>0)`) was calculated for the decision and then again by each
element's call.

## Decision (step 6 of the Codex consult posted on #228)

- In the one-cell case `evaluateCallOverArrays` still returns null, and the call reads its arguments as written, but
  first hands each call operand's value to `operandKeeper` (computedRangeReads.ts), which keeps it in the call's
  computed-reads map. The call's own reading of that argument finds the value there. The call reads the argument at
  its own place, so it decides as before what the value means there (a match type, a column index), in the order it
  always has. A first version rewrote the call with the value written in place of the operand; the round-1 review
  found that this changed how MATCH and the lookups classify and order the argument (`MATCH({2},{1;3},SEQUENCE(1,1,2))`
  answered 1, `VLOOKUP(2,{1;3},SEQUENCE(1)/0,FALSE)` #DIV/0!), so it was replaced.
- A value is kept only where the operand is a whole argument, so the call's reading of that argument finds it; a call
  inside a larger argument (`ABS(RANDARRAY(1,1)+1)`) is read again as part of that argument. It is kept only where
  its text is written once in the call: an operand written again, as a whole argument or inside another
  (`ROUND(R,R+1)`), draws on its own as on main, since the map is keyed by text. Not where another argument may hand
  a callback (`LAMBDA(…)` or any bare name, a LET's local name included, so `ROUND(R,LET(x,1,x))` draws twice): the call evaluates the body through the same readers, with names written
  in, so a body may come to read like the operand (`MAKEARRAY(R,1,LAMBDA(i,j,RANDARRAY(j,j,2,3,TRUE)))`). Not in a
  Database function, which reads criteria formulas through the same readers per record. Not where its value is an
  error (the failure behind it, its message and kind in the sheet's errors, is reported only by the call's own
  reading), or where it names a chart. Unlike the step 2 reads, a draw is kept: the value is the one draw the call
  makes.
- The Analysis ToolPak logical check (`refusesLogicalAhead`) reads through the same readers, so `EDATE`, `WORKDAY`
  and `MROUND` find the kept value and still refuse a logical one.
- `matchCallOverArray` leaves a text or logical match type naming a sheet the workbook lacks (or any sheet, where the
  sheets are unknown), or one an operand's value could not stand for (`keepsOperand`: it may draw a chart, directly,
  through a callback or through Database criteria), to the call: its reading reports the missing sheet's #REF!, and
  draws the chart last, as the cell shows. A numeric one is rewritten as on main.
- `matchCallOverArray` writes a text match type as a string literal and a logical one as itself; MATCH reads them
  as it reads any. An error, a table or a blank is still left to the call. A rewritten type equal to the written one
  ends the rewrite.

## Verification

- `tests/engine/test_liftedOperandReadOnce.ts`: the operand calculated once (SEQUENCE, LET, SORT, RANDARRAY, LET with
  RAND, IF and CHOOSE deciding by a one-cell call, MATCH at either place), the answer taken from the one draw, two
  operands written alike left to the call as on main, an error operand read again with its report kept, a computed
  match type, column index and error position answering and reporting as on main, an operand written again, beside a
  callback or in a Database function drawing as on main, ToolPak functions reading once, lifting over
  several elements and blank cells answering as before; MATCH's text and logical match types calculated once, and
  the pure rewrite in both directions. The new cases fail on main.
- Old against new over generated calls to every function with lifted operands (one-cell and several-cell call
  operands, alone or inside a division, a sum, a negation or a join, constants, references, errors, blanks, wrapped in IFERROR, SUM, ROWS, TYPE, INDEX, ISERROR, IF and MAP),
  and MATCH, VLOOKUP, HLOOKUP, XMATCH, ROMAN, ROUND and ISERROR alone over lookup tables and text, logical, error,
  blank and table values: identical values, spill rows and sheet errors.

## Left open

The evaluator's early error checks (an empty argument a function refuses, the error at a range place) still read an
operand through the call's original readers, so an operand they read is calculated again there, as on main. An
operand whose value is an error, or that fails to calculate, is still calculated twice, and so is a call inside a
larger argument, an operand whose text is written again in the call, one beside a callback and one in a Database
function; so is a MATCH match type
that is an error, a blank or a table, names a missing sheet or may draw a chart. The computed table reads of step 2 keep only values that answer alike, so a
volatile table argument is still drawn twice there. #228 stays open for these.
