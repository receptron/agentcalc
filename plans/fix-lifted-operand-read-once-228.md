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

- `evaluateCallOverArrays` answers a `LiftedCall`: the value element by element as before, or, in the one-cell case,
  the call with each call operand replaced by the value already calculated, written as an element's formula writes it
  (`calledValuesWritten`). The evaluator evaluates that call in place of the written one, as it does MATCH's
  rewritten call. Constant operands stay as written, so a one-cell array constant is read as before.
- Where a call operand's value is an error the call is left as written and reads it again: the failure behind the
  error (its message and kind in the sheet's errors) is reported only by that reading. A call operand that fails to
  calculate still returns null, as before.
- `matchCallOverArray` writes a text match type as a string literal and a logical one as itself; MATCH reads them
  as it reads any. An error, a table or a blank is still left to the call. A rewritten type equal to the written one
  ends the rewrite.

## Verification

- `tests/engine/test_liftedOperandReadOnce.ts`: the operand calculated once (SEQUENCE, LET, SORT, RANDARRAY, LET with
  RAND, IF and CHOOSE deciding by a one-cell call, MATCH at either place), the answer taken from the one draw, two
  operands written alike drawn each on its own, an error operand read again with its report kept, lifting over
  several elements and blank cells answering as before; MATCH's text and logical match types calculated once, and
  the pure rewrite in both directions. The new cases fail on main.
- Old against new over generated calls to every function with lifted operands (one-cell and several-cell call
  operands, constants, references, errors, blanks, wrapped in IFERROR, SUM, ROWS, TYPE, INDEX, ISERROR, IF and MAP),
  and MATCH alone over text, logical, error, blank and table match types: identical values and identical sheet errors.

## Left open

An operand whose value is an error, or that fails to calculate, is still calculated twice; so is a MATCH match type
that is an error, a blank or a table. The computed table reads of step 2 keep only values that answer alike, so a
volatile table argument is still drawn twice there. #228 stays open for these.
