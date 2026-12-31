# fix: a LET binding a drawn choice beside a literal INDIRECT binds the reference it picks (#990)

## Problem

A1:A4 = 1, 2, 3, 4, RAND scripted at 0.2: `=LET(d,IFERROR(1/(RAND()>0.5),A2),SUM(d:A4)+INDIRECT("A1"))` answers
`#VALUE!`, where the written form and the same LET with `INDEX(A1:A2,1)` in place of the INDIRECT answer 10.

## Cause

`calculator.ts` `cellForms` decides once per cell whether it may hold drawn decisions (`cellMayHoldDecisions`). Any
INDIRECT vetoes it (`sheetMentions.ts`: INDIRECT's text may name a missing sheet, which fails ahead of a draw). With the
veto, `let-lambda.ts` `bindingAfter` / `bindingFor` neither bind a catcher's first argument in its own turn nor hold a
choice's decider, so the name binds the choice's value (2) rather than the reference it picks (A2), and `2:A4` is
`#VALUE!`. The same veto covers IF, IFS, CHOOSE, SWITCH and IFNA bindings.

## Rule (what is permitted)

`literalIndirectPermit.ts` `letHoldsBesideLiteralIndirects`, decided once on the cell's formula as written, where the
cell may not hold decisions otherwise:

- the formula writes no defined name or table (its text with names written in is the text as written);
- it is one LET call, brackets around it aside, its name touching its bracket, so nothing outside the LET draws ahead
  of its bindings;
- every INDIRECT in it is `INDIRECT("ref")`, its name touching its bracket, with one text literal naming a cell or a
  bounded range of cells in A1 style on Excel's grid, with no sheet;
- with each such call written as its reference, the cell may hold decisions (`cellMayHoldDecisions`).

Where it holds, only the LET bindings read as in a cell that may hold decisions (`heldDecisionVeto.ts`
`mayHoldLetDecisions`). Every other reading in the cell, and every other cell, reads as before.

## Left open (part of #990)

- A LET that is not the whole formula (`=LET(d,…,SUM(d:A4))+INDIRECT("A1")`): main draws such a LET ahead of a
  drawn choice written before it, so a bound reference there would answer in another order than the written form.
- Any other INDIRECT (computed text, a cell, a sheet, `A1` style flag, a spaced name), a defined name, and an INDIRECT
  in the catcher's fallback.

## Verification

- Old vs new over generated formulas (drawn catchers and choices bound by LET, bodies using the name as a range end,
  as a reference and as a value, literal and refused INDIRECT forms, LETs within and beside other calls, draws before,
  after and around the binding; run `p990/gen.py` then `run.mts` in the scratchpad): every changed answer and draw count
  equals the formula with each literal INDIRECT written as its reference, and no formula outside the permit changed.
- `tests/engine/test_letBindingBesideIndirect.ts`: the issue's rows, the forms against their written-in-place form,
  formulas outside the permit pinned to main's answer, and a seeded generated check.
- `tests/engine/test_literalIndirectPermit.ts`: the permit in both directions. Dropping the LET-only scope, the
  whole-LET condition, the name check, the literal check, the grid check or the veto re-check each turns a test red.
