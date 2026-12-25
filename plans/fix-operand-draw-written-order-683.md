# fix: an expression over arrays reads its operands in written order (part of #683)

## Problem

An expression over arrays whose one scalar draw is spread over its elements (`operandsSpreadingDraws`, #546) read
every table operand first and the spread draw last (`tablesDrawnLast`). A table operand that draws, directly
(`RANDARRAY(1)*0`) or through a helper (`REDUCE(1,{100},RANDBETWEEN)`, `INDEX(RANDARRAY(1)*100,1)`, a `LAMBDA`), so
took its draw before a `RAND()` written to its left: `=RAND()+(REDUCE(1,{100},RANDBETWEEN)>50)` differed from
`=LET(a,RAND(),b,REDUCE(1,{100},RANDBETWEEN),a+(b>50))`.

## Change

`evaluateOverArrays` reads each operand's table in written order (`tablesInWrittenOrder`). The spread draw is one value
spread over the elements, so the order it is read in changes no element's arithmetic, only which draw it takes. Error
precedence is decided per element from the operands' places, not from the order they were read.

`test_spreadDraw.ts` pinned the old order in one row (`{0;0}+RAND()-RANDARRAY(1)` against a LET binding the
RANDARRAY first); it now binds them in written order.

## Verification

- `tests/engine/test_spreadDraw.ts`: the issue's rows and a direct `RANDARRAY` operand on either side of the draw
  answer as the same draws bound by LET in written order; each fails on main.
- Old-vs-new run over generated expressions (a scalar draw, a reference or no draw, beside one or two table operands that
  draw or do not, under each operator): every formula that changed holds a drawing table operand and another draw;
  sampled changes answer as the LET binding the draws in written order, which main does not.

## Left open (#683)

- A scalar draw beside another call is not spread: each element reads it after the tables
  (`=RAND()+RANDARRAY(1)*0+ABS(1)`), as #575 tracks for lifted functions.
- `=RAND()+IF(REDUCE(1,{100},RANDBETWEEN)>50,1,4)`: the IF's argument draws the helper twice (#711).
