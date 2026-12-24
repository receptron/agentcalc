# A choice decided by a table takes the operands its decision calculated (part of #279)

## Problem

`=AGGREGATE(14,4,A1:A4,IF(RANDARRAY(1,A2)<0.2,1,2))`: an aggregate or a reference reader decides a choosing call
ahead (`chosenReading`), calculating its first deciding argument. When that answers a table the decision gives up and
the call is taken element by element over its array operands (`evaluateCallOverArrays`), which calculates
`RANDARRAY(1,A2)` again: two draws, the answer from the second. #562 skipped the decision for a literal-sized
`RANDARRAY` alone; a calculated size, `RANDARRAY`'s other arguments, and a later IFS or SWITCH condition the decision
reaches still drew twice.

## Change

- `decidingOperands.ts` (new): while `chosenOf` decides, every call operand `arrayEvaluation.ts`'s `callValue`
  calculates is noted for that decision (the innermost, when decisions nest). When the decision gives up (null), the
  operands noted that answered tables of more than one cell are kept under their text (`readAheadValues.ts`), and
  `callValue` takes one kept for its operand before calculating it. A decision one value settles keeps nothing, since
  the call is not then taken over its operands.
- The store's rule from #572 holds unchanged: a value is kept only in the scope a reader opens around its deciding and
  calculating of one argument, and only where that argument is the choice itself; it is taken in that scope only.
  `statistical.ts` (SUM, COUNT, AGGREGATE and the other list readers) now opens that scope around an argument written
  as a choosing call, beside `referenced`, ROWS / COLUMNS and AREAS, which already did. Other arguments are read
  without one, so a chain of cells through them costs no more stack.
- A one-cell answer is left out: there the call over its operands answers one value and is read again by its own
  function, which calculates the operand anew, so a value kept would be taken by the wrong reading.

## Left out

- A one-cell table deciding (`IF(RANDARRAY(1,1)<0.2,…)`), still calculated three times.
- A choice that is only part of the reader's argument (`SUM(IF(…)+0)`), or read by a reader that opens no scope, draws
  as before.
- A scalar draw inside an expression over arrays, drawn once per element (#546).
- The other residuals listed on #279.

## Verification

- Old and new answers compared over choosing calls whose deciding arguments hold call operands answering tables
  (multi- and one-cell, calculated sizes, errors, picks, filters, spills), in aggregates, reference readers, callbacks,
  `LET` and pairs: no difference.
- `tests/engine/test_decidingOperandsReadOnce.ts`: AGGREGATE, later conditions, two occurrences, the operand written
  again outside, and every chooser, reader and branch in its matrix answering as RANDARRAY answering its first table
  every time.
- Chains of `SUM`, `SUM(…+0)` and `COUNT` cells overflow at the same length with and without this change.
