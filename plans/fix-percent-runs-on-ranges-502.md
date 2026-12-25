# fix: a run of postfix % on an operand holding a range answers its value (part of #502)

## Problem

`=SUM(S!A1:A2)` followed by a thousand `%`, a formula Excel accepts, answered `#ERROR!`. #615 wrote a run of `%` as one
bracket only when its operand held no `:` anywhere, so an operand holding a range kept one bracket per `%`, nested as
deep as the run, which the evaluator reads by recursion.

## Rule (settled with Codex on #502, comment 8052438263)

A run of `%` is decided once, at its first `%`, from the operand there. It divides one bracket once per `%` when that
operand holds a `:` only inside a call or group of its own (`SUM(A2:A3)`, `(A1:A2+1/100)`), each `:` between
characters a reference can end and start with (a letter, digit, `_`, `$`, `.` or quote, `)` on the left, `(` on the right), or is a whole
reference (`A1:A2`, `S!A1:B2`, `A1:A2:B3`, `(A1):(B2)`, read by `wholeReference`). Any other operand holding a `:` keeps
a bracket per `%`: a top-level chain that is not a whole reference (`(A1):(3)`, `INDEX(…):A2`), and a `:` with anything
else beside it (`:1`, `SUM(1,:A2)`, `SUM(A1 :A2)`, `SUM(A1::B2)`). The rule names what may flatten, so a shape it does
not name keeps the old nested form.

Division runs left to right, each step rounding as the nested form did, element by element on a range. The colon rule
matches characters, not references, so text that is no formula (`(.:.)`) can flatten; as in #615, only the leftover
text of such an unreadable formula changes, never a formula the evaluator reads.

## Change

- `percentOperator.ts`: `percentAsDivision` keeps the run's decision (`PercentRun`), made by `isFlatRunOperand` at the
  run's first `%`; a later `%` of a flat run divides inside the bracket the one before wrote. A `%` that wraps
  more than the bracket before it ends the flat form, and the rest of the run nests as before. The run is classified
  once rather than at every `%`; each `%` still scans the text before it.
- `rangeOperands.ts`: `wholeReference` reads a chain with one memo of its groups' kinds, as `rangeChains` does, so a
  deep left-nested chain is read once per group rather than once per enclosing group.
- `tests/engine/test_percentRuns.ts`: `A1:B2%%` is now one bracket.

## Verification

- `tests/engine/test_percentRunsOnRanges.ts`: the rewrite of each operand shape, runs of thousands on a call, a group
  and ranges, each cell divided once per `%` with its rounding, and errors in place beside a competing one.
- A throwaway differential of the base and this branch over generated formulas (range-bearing and malformed operands,
  runs with spaces, in arithmetic, joins, calls and range contexts) on generated sheets, comparing whole spilled blocks,
  run as `yarn -s tsx <harness> <seed> <count>`: no difference.

## Left out

- Calls and grouped arithmetic nested hundreds deep (`ABS(ABS(…))`, `((…1+1)…)`) still answer `#ERROR!`: making
  evaluation stack-safe is its own change under #502.
