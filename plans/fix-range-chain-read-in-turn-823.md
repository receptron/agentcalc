# fix: a range ending at a drawn reference call is read in its turn, as the reference it names (#823)

## Finding

After #857 and #885, a range chain ending at an INDEX, OFFSET or INDIRECT whose position, area or text is drawn still
answered `#VALUE!`, a wrong count, or a draw out of its written order where #857's whole-cell rewrite did not reach: an
aggregate under an operator (`=SUM(R)+1`), two drawing chains in one aggregate, a chain naming a sheet, two drawing ends,
OFFSET and INDIRECT ends, and an INDEX of a union whose row and area both draw. Two causes:

1. A reader reached the chain as text it did not take for a reference, evaluated it, and got a table where it reads one value (`scalarOf` → `#VALUE!`).
2. `resolveIndexRanges` and `resolveOffsetAndIndirect` (referenceCalls.ts) read a drawing call ahead, right to left, so a later drawing end took its draw before an earlier one.

## Change (the owner's direction: one shared lazy resolver)

- `rangeChainCallEnds.ts` (pure): whether an argument is one range chain ending at a reference call, its ends in written order.
- `rangeChainReadAhead.ts` (`readsInTurn`, `readsCellInTurn`): the one shape read in turn, stated as what is permitted, so a shape nobody listed keeps the reading it had. Drawing chains written as whole arguments of one aggregate reading each argument once, in written order (`SUM`, `COUNT`, `COUNTA`, `PRODUCT`, `MAX`, `MIN`, `AVERAGE`), the aggregate in no bracket of the formula; no draw anywhere outside the chains; each operand a written reference or a call end whose picked-from reference draws nothing and whose positions are written only of numbers, text, logicals, operators and calls that read only their own arguments (`RAND`, `INT`, `IF`, `CHOOSE`, `IFERROR`, rounding, `MOD`, `ABS`), no array; every other argument holding a reference call either free of range operators once its reference calls are set aside or a range chain the resolver takes, and no reference call outside the aggregate; no call made on a call's answer (`LAMBDA(x,x)(1)`).
- `rangeChainReference.ts`: the shared resolver. Each call end is read once, left to right (INDEX in area mode, its drawing positions decided in written order when its area draws; OFFSET and INDIRECT through `resolvedCall`); the first failure, or an end resolving to a missing sheet, is the whole's #REF!; the ends are joined on their sheets (`joinedEnds`, now exported) and bounded as the evaluator bounds chains. An argument naming a missing sheet makes every chain #REF! with nothing drawn.
- It is reached at two entry points, each only for a cell formula of that shape: the call boundary (`withRangeChainsRead`) and the range operator path (`calledReference`, a written drawing end only).

## Left out (reads as on main)

- Every other reader: `COUNTIF`/`SUMIF`, `SUMPRODUCT`, `CONCAT`/`TEXTJOIN`, `MATCH`, `ROWS`, `SUBTOTAL`, `FREQUENCY`, `NPV`, the array functions, `LARGE`/`SMALL`, a lifted call (`SUM(ABS(R))`).
- An aggregate nested in another call or a bracket (`IF(TRUE,SUM(R),0)`, `IFERROR(SUM(R),…)`, `COUNTA(IFERROR(SUM(R),0))`), a chain in a union, two aggregates holding chains.
- Any other draw in the formula (`SUM(RAND(),R)`, `SUM(R)+RAND()`, `SUM(R,IF(RAND()<0.5,10,20))`).
- An end whose position reads a reference, calls anything else (`SUMIF`, `MATCH`, a cell reference, a name) or holds an array, or whose picked-from reference draws.
- A range ending at a reference call the resolver does not take (`A1:TRIMRANGE(A1:A4)`, `A1:INDEX(OFFSET(…),3)`, `A1:IF(TRUE,OFFSET(…),A2)`), a reference call outside the aggregate, a call on a call's answer.

## Verification

- `tests/engine/test_rangeChainReadInTurn.ts`: in-order aggregates × chain shapes × draw scripts against the same formula with each drawn decision written as its value (answer and draw count); refused shapes pinned at main's answers, measured beside main; the pure predicate both ways.
- Pins in `test_indexRangeEndDrawnChoice.ts` and `test_unionIndexRangeEnd.ts` that held main's wrong answers for admitted shapes move to the decided answer; the rest keep main's.
