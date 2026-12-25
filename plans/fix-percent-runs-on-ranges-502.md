# fix: a run of postfix % on an operand holding a range answers its value (part of #502)

## Problem

`=SUM(S!A1:A2)` followed by a thousand `%`, a formula Excel accepts, answered `#ERROR!`. #615 wrote a run of `%` as one
bracket only when its operand held no `:` anywhere, so an operand holding a range kept one bracket per `%`, nested as
deep as the run, which the evaluator reads by recursion.

## Rule (settled with Codex on #502, comment 8052438263)

A `%` right after one that applied divides the same bracket once more when the operand of the run holds a `:` only
inside a call or group of its own (`SUM(A2:A3)`, `(A1:A2)`) or is a whole range reference (`A1:A2`, `S!A1:B2`,
`'My Sheet'!A:A`). The operand of the run is the bracket's inside without the divisions the run wrote, and without each
bracket an earlier `%` of the run wrote around it, so a run kept nested is judged by its operand. A range chain of any
other shape (`A1:A2:B3`, `(A1):(3)`, `INDEX(…):A2`) and a malformed one (`:1`) keep a bracket per `%`.

Division runs left to right, each step rounding as the nested form did, element by element on a range.

## Change

- `percentOperator.ts`: `isPercentBracket` judges the run's operand (`runOperand`) by `hasTopLevelColon` and
  `isSoleRangeReference`.
- `tests/engine/test_percentRuns.ts`: `A1:B2%%` is now one bracket.

## Verification

- `tests/engine/test_percentRunsOnRanges.ts`: the rewrite of each operand shape, runs of thousands on a call and on a
  range, and each cell divided once per `%`.
- A throwaway differential of the base and this branch over generated formulas (range-bearing and malformed operands,
  runs with spaces, in arithmetic, joins, calls and range contexts) on generated sheets, comparing whole spilled blocks,
  run as `yarn -s tsx <harness> <seed> <count>`: no difference.

## Left out

- Calls and grouped arithmetic nested hundreds deep (`ABS(ABS(…))`, `((…1+1)…)`) still answer `#ERROR!`: making
  evaluation stack-safe is its own change under #502.
