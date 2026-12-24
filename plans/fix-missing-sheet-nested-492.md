# fix: a bracketed part standing for a missing-sheet operand (#492)

## Decision

#492 asks whether a missing-sheet operand one level down should be `#REF!` too.

- A bracketed part of the cell's formula: yes. `=NA()+(Missing!B1*2)` is `#REF!`, as `=NA()+Missing!B1` is.
  The rule of #434 already answers the cell's formula ahead of the operand, so the change is only in what counts as
  the operand: a group that is no union, whose own expression has such an operand, counts as one.
- An operand inside a call's argument, a LET or LAMBDA body included: no. The first error in turn stays the answer,
  documented in docs/functions.md.

## Why not inside a call

Three carriers were tried over three review rounds, each moving the expression's first error to `#REF!`:

- An internal call wrapping the argument lost spill widths, circular diagnostics and name binding, and a defined
  name could call it.
- A cell of the missing sheet read ahead of the argument kept those, but the evaluator then drops a circular
  diagnostic it reports without the extra operand.
- Narrowing to forms with no other reference or call leaves only arguments whose answer depends on the call
  around them lifting element by element, which the text cannot tell.

Each carrier made the evaluator's reads, layout or diagnostics differ from the formula as written. Codex's review
of the design (PR #527, round 2) chose this boundary: what is permitted is the cell's own formula; inside a call
nothing is rewritten.

## Tests

- tests/engine/test_missingSheetOperands.ts: groups found by the reader, unions, calls inside a group and unpaired
  brackets not found; engine answers for groups, kept answers inside calls.
