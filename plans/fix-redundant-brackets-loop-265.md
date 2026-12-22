# fix: redundant brackets hide a circular reference (#265)

## Problem

On a cell that refers to itself, `=(1/0)-B2` answered #DIV/0! where `=1/0-B2` answered #REF!, and `=(1/0)-A2:B3`
answered #SPILL! where `=1/0-A2:B3` answered #REF!. The evaluator works out top-level bracket groups before it
substitutes references, and a group that failed threw at once, so the references outside it were never read. A
read is what finds a circular reference, so the brackets hid the loop.

## Decision (settled with a Codex consult, posted on #265)

Reads do not depend on brackets. When a group fails, the references outside every group are still read through the
ordinary read path, their answers discarded, and the formula then fails as before. A loop found by those reads is
answered by the circular-reference handling (#REF! with iteration off; with iteration on the passes read previous
values, so `(1/0)-B2` answers #DIV/0! like `1/0-B2`). Error precedence between ordinary errors is untouched:
`failureAt` still decides which error wins. Rejected: left-to-right first error everywhere (changes unbracketed
answers), static loop detection (changes lazy branches), special-casing self-reference (indirect loops must match).

## Implementation

- `src/engine/referencesOutsideGroups.ts`: the references an expression names outside a set of groups. Pure.
- `withGroupsEvaluated` (evaluator.ts): on a failed group, read those references with `context.getCellValue` in
  substitution's order (right to left), stopping at a read that throws a formula error as substitution does, then
  throw the group's failure through `failureAt`. Reading in another order, or past a throw, settled competing spills
  and loops differently from the bare spelling (review round 1).

## Verification

- `tests/engine/test_redundantBracketReads.ts`: the issue's rows, an indirect loop, the non-circular cases keep the
  group's error, iteration on, and a generated comparison of `(lead) op tail` against `lead op tail`
  (REDUNDANT_BRACKETS_SEED). Without the evaluator change the issue rows and the generated check fail.

## Left open

- The reads make the bracketed spelling as deep as the bare one: a chain `=(1/0)+A2` copied down a thousand rows now
  meets the engine's existing recursion limit where `=1/0+A2` and `=A2` chains already do. An explicit work stack for
  dependency reads would lift it for every spelling; that is a separate engine change.
- `=(1/0)+B1+Absent!B1` answers #DIV/0! (left first, `failureAt`) where the bare spelling answers the missing sheet's
  #REF!, thrown while substituting. The reads and the loops they find match; which error wins is the ordinary
  precedence question below.

- The plugin rows added to #265 later (`(FALSE-'My Sheet'!C5)-F5:F6`, `ROWS(($A2):CHOOSE(...))`, the `IF(...)`
  row) are about ordinary error precedence and range chains, not reads; per the consult they go in a separate PR.
- `(Absent!A1):B2` answers #VALUE! where `Absent!A1:B2` answers #REF!: the consult answers #REF! (a missing sheet
  fails before the two-sheet comparison), fixed in range-chain resolution with sheet knowledge, separately.
