# fix: XIRR refuses a logical guess however its cash flows are written (Part of #228)

## Problem

Excel answers #VALUE! for a ToolPak function given a logical in a number place, `XIRR`'s guess included (recorded:
`opt_xirr_guess_bool` in `tests/engine/fixtures/toolpak-logical-argument-excel.json`). The engine's refusal reads the
arguments ahead in written order and stops at an array place that is not an array constant, so it never reached
`XIRR`'s guess after a range or a calculated array: `=XIRR(A1:A2,B1:B2,TRUE)` read the guess as 1 and answered a rate.

## Decision (from the Codex triage consult on #228)

In `xirrHandler`, once the flows and dates are read without an error, read the guess once: a logical is #VALUE!,
anything else is read as `numberArgumentAt` reads it (`numberFromCalculated` on the value already calculated). An
error in the flows or dates still answers first, an omitted or empty guess keeps its reading, and a drawing guess draws
once.

## Verification

- `tests/engine/test_toolpakLogicalArgument.ts`: a written, referenced and calculated logical guess after a range, a
  calculated array and a drawing array; the flows' error first; a text-number cell and an empty guess as before; a
  drawing guess choosing a logical answers #VALUE! in one draw. Reverting the handler turns these red.
- Differential, main against the branch over XIRR with range, constant and calculated flows and dates and a spread of
  guesses (scripted draws): every changed answer is a guess that reads as a logical, now #VALUE!.
