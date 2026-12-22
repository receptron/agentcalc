# fix: redundant brackets hide a circular reference (#265)

## Problem

On a cell that refers to itself, `=(1/0)-B2` answered #DIV/0! where `=1/0-B2` answered #REF!, and the issue reports
#SPILL! for `=(1/0)-A2:B3` where `=1/0-A2:B3` answered #REF!. The evaluator works out top-level bracket groups before
it substitutes references, and a group that failed threw at once, so the rest of the formula was never read. A read
is what finds a circular reference, so the brackets hid the loop.

## Decision (settled with a Codex consult, posted on #265)

Reads do not depend on brackets. When a group fails, the rest of the formula is still evaluated for its reads, its
answer dropped, and the formula then fails as before. A loop found by those reads is answered by the
circular-reference handling (#REF! with iteration off; with iteration on the passes read previous values, so
`(1/0)-B2` answers #DIV/0! like `1/0-B2`). Error precedence between ordinary errors is untouched: `failureAt` still
decides which error wins. Rejected: left-to-right first error everywhere (changes unbracketed answers), static loop
detection (changes lazy branches), special-casing self-reference (indirect loops must match).

What is permitted, stated once (review rounds 1-3 each found a read the earlier hand-made traversals did differently
from the bare path): the rest of the formula is read by the evaluator's own path, not by a copy of it. The text it
reads is the formula with each group written as its value, a failed group as 0, except a failed group naming a
reference to a missing sheet, written as that reference, so its read throws where it would without the brackets and
ends the reads there. Groups are still evaluated first and read their own references first, and `failureAt` may still
read left operands after; neither is changed. So the bracketed spelling reads what the bare one reads only up to
that group-first order: `=IFERROR((1/0+A2)+C1,C2)` reads A2 inside the group before C1, and with B1
`=IFERROR(A1,7)`, `=(1/0+B1)+Absent!A1` reads B1 where `=1/0+B1+Absent!A1` stops at the missing sheet first.

## Implementation

- `withGroupsEvaluated` (evaluator.ts): on a failed group, `readThrough` evaluates
  `withOutcomesWritten(expr, groups, outcomes, failedGroupForReads(context))` with `context.evaluateFormula`, drops
  its answer and any formula error, then throws the group's failure through `failureAt`. The success path writes the
  groups with the same `withOutcomesWritten`. The text left after the groups holds no calls (they are replaced by their
  values before), so the read-through draws nothing.

## Verification

- `tests/engine/test_redundantBracketReads.ts`: the issue's rows, loops through another cell and through a range,
  the non-circular cases keeping the group's error, an error left of the group winning, competing spills and
  comparisons settling as in the bare spelling, a missing sheet ending the reads (beside the group, inside another
  group, inside a whole-formula group and a grouped comparison), reading on past a read answering an error, one
  iteration pass, iteration on, and a generated comparison of `(lead) op tail` against `lead op tail` over arithmetic,
  concatenation and comparison (REDUNDANT_BRACKETS_SEED). On main's evaluator all but the non-circular, precedence
  and iteration-on checks fail.
- Differential, main's evaluator against this one, on generated loop-free formulas with nested groups over values,
  errors, blanks, text, a spill and a missing sheet: a throwaway harness (not kept; the generated suite above holds its
  property), identical grids on the seeds tried.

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
