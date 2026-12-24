# A choice decided by a table takes the operands its decision calculated (part of #279)

## Problem

`=AGGREGATE(14,4,A1:A4,IF(RANDARRAY(1,A2)<0.2,1,2))`: an aggregate or a reference reader decides a choosing call
ahead (`chosenReading`), calculating its first deciding argument. When that answers a table the decision gives up and
the call is taken element by element over its array operands (`evaluateCallOverArrays`), which calculates
`RANDARRAY(1,A2)` again: two draws, the answer from the second. #562 skipped the decision for a literal-sized
`RANDARRAY` alone; a calculated size, `RANDARRAY`'s other arguments, and a later IFS or SWITCH condition the decision
reaches still drew twice.

## Change

What is PERMITTED, all else refused: a value passes from a decision to the calculation of the same choice occurrence,
for the same operand occurrence, in the same cell.

- `decidingOperands.ts` (new): while `chosenOf` decides a choice with a call in a deciding place, each deciding argument
  it calculates is a frame: its text, where it starts in the choice (`argumentStarts.ts`), and the cell. The first
  evaluation over arrays of exactly that text, for that cell, notes its direct call operands answering tables of more
  than one cell, at their place in the choice; an operand calculated by anything that evaluation reads, another cell
  included, is not noted. A deciding argument that is itself one call answering such a table, bare or in brackets, is noted whole at
  the call's place.
- When the decision gives up, the noted operands are kept in the reader's scope (`readAheadValues.ts`, the rule from
  #572: kept only where the reader's argument is the choice itself) under the choice's text, the operand's place and its
  text. `evaluateCallOverArrays` taking that same choice element by element takes, for each call operand, the value kept
  at its own place, and calculates every other operand as before.
- The list readers in `statistical.ts` (SUM, COUNT, AGGREGATE and the others) open that scope around an argument that is
  such a choice, as `referenced`, ROWS / COLUMNS and AREAS already do. A choice with no call in a deciding place, and any
  other argument, is read on main's path, so a chain of cells through it costs no more stack.
- A one-cell answer is left out: there the call over its operands answers one value and is read again by its own
  function, which calculates the operand anew.

## Left out

- A one-cell table deciding (`IF(RANDARRAY(1,1)<0.2,…)`), still calculated three times.
- A choice that is only part of the reader's argument (`SUM(IF(…)+0)`), or read by a reader that opens no scope, draws
  as before.
- A choice rewritten before it is taken element by element, as when a branch call answering a reference
  (`INDEX(A1:A4,1)`) is written as that reference: the call taken is no longer the choice decided, so nothing is handed.
  Carrying places through that rewrite would put work on every call's path.
- The other residuals listed on #279.

## Verification

- Old and new answers compared over choosing calls whose deciding arguments hold call operands answering tables
  (multi- and one-cell, calculated sizes, errors, picks, filters, spills), in aggregates, reference readers, callbacks,
  `LET` and pairs: no difference. A second grid, whose deciding operand reads another cell (this sheet or another) that
  calculates the choice's branch operand, also shows no difference; it does show the first design's cross-cell capture.
- `tests/engine/test_decidingOperandsReadOnce.ts`: AGGREGATE, later conditions, two occurrences, the operand written
  again outside or elsewhere in the choice, another cell's operand, a whole deciding call, and a matrix of choosers,
  readers and branches answering as RANDARRAY answering its first table every time. `test_decidingOperands.ts` and
  `test_argumentStarts.ts`: the noting rules and argument places.
- Chains of `SUM`, `SUM(…+0)`, `COUNT`, `IF(SEQUENCE(…)…)` and scalar-choice cells overflow at the same length with and
  without this change (`--jitless` too). A chain of cells that each go through the handoff overflows a few cells
  sooner: the scope frame and the handing frame are on that path, and folding either into its caller moves the cost onto
  scalar chains.
