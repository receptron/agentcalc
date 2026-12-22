# fix: redundant brackets hide a circular reference (#265)

## Problem

On a cell that refers to itself, `=(1/0)-B2` answered #DIV/0! where `=1/0-B2` answered #REF!, and `=(1/0)-A2:B3`
answered #SPILL! where `=1/0-A2:B3` answered #REF!. The evaluator works out top-level bracket groups before it
substitutes references, and a group that failed threw at once, so the references outside it were never read. A
read is what finds a circular reference, so the brackets hid the loop.

## Decision (settled with a Codex consult, posted on #265)

Reads do not depend on brackets. When a group fails, the formula still makes the reads substitution would make of
it, their answers discarded, and then fails as before. A loop found by those reads is answered by the
circular-reference handling (#REF! with iteration off; with iteration on the passes read previous values, so
`(1/0)-B2` answers #DIV/0! like `1/0-B2`). Error precedence between ordinary errors is untouched: `failureAt` still
decides which error wins. Rejected: left-to-right first error everywhere (changes unbracketed answers), static loop
detection (changes lazy branches), special-casing self-reference (indirect loops must match).

This adds one traversal and nothing else. The groups are still evaluated first and read their own references first,
and `failureAt` may still read left operands after it; neither is changed here. So the bracketed spelling reads what
the bare one reads, but not always in the same order: `=IFERROR((1/0+A2)+C1,C2)` reads A2 inside the group before C1.

## Implementation

- `withGroupsEvaluated` (evaluator.ts): on a failed group, `readAsSubstitutionWould(expr)` makes the bare path's reads:
  the blank checks of a comparison's sides (`blankComparisonSides`), then every reference right to left, as
  `substituteCellRefs` reads them, ending at a read that throws a formula error. A reference inside a group is read
  again from its settled value, so a group whose read threw (a missing sheet) ends the traversal where the bare
  spelling's substitution ends. Then the group's failure is thrown through `failureAt`. Earlier forms (references
  outside groups only, left to right, past a throw, no comparison checks) settled competing spills and loops
  differently from the bare spelling (review rounds 1 and 2).

## Verification

- `tests/engine/test_redundantBracketReads.ts`: the issue's rows, loops through another cell and through a range,
  the non-circular cases keeping the group's error, an error left of the group winning, competing spills and
  comparisons settling as in the bare spelling, the traversal ending at a throwing read (also one inside another
  group) and going on past a read answering an error, one iteration pass, iteration on, and a generated comparison of
  `(lead) op tail` against `lead op tail` (REDUNDANT_BRACKETS_SEED). On main's evaluator all but the
  non-circular, precedence and iteration-on checks fail.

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
