# fix: a run of postfix % answers its value (part of #502)

## Problem

`=1%%%…%` with a thousand percents, a formula Excel accepts, answered `#ERROR!` (`Maximum call stack size exceeded`).
`percentAsDivision` wrote each `%` as a bracket around the operand, so a run of k percents became brackets nested k
deep, `(((1/100)/100)/100)`, which the evaluator reads by recursion.

## Change

`percentOperator.ts`: a `%` written right after one that applied divides the same bracket once more, `(1/100/100/100)`.
Division runs left to right, so each step rounds and underflows as the nested form did; the chain is read by the loop
the bare operator chains already use. Only a `%` whose operand is exactly the bracket the `%` before it wrote, holding no `:`, is flattened; a `%` after a
space, and a run on a range (a malformed one such as `:1%%` answers its leftover text, read in the nested form), keep
today's rewrite.

## Decision (settled with Codex before coding)

- The flat form is the nested form's value for every operand `percentAsDivision` accepts.
- Brackets or calls nested a thousand deep (`((…1+1)…)`, `IF(1,IF(1,…))`) are left: Excel documents 64 levels of
  nested functions but no limit for grouping brackets, so refusing them is a compatibility decision of its own. The PR
  is Part of #502, which keeps them.

## Scope of the behaviour claim (settled with Codex)

Every formula the evaluator can read answers as before, value and error alike. A malformed formula, one answered through
the leftover text of the rewrite (shown, or consumed by another call such as `LEN`), is excluded: any change to the
rewrite's text shows there, and its leftover now holds a flattened run where it held nested brackets.

## Verification

- `tests/engine/test_percentRuns.ts`: a run of thousands; each run length on numbers, a reference, a string, a group
  and a call equals 100 divided out in turn; precedence beside `^` and a leading minus; errors.
- `tests/engine/test_percentOperator.ts`: the rewrite of a run, and of a run split by a space.
- A throwaway differential of the base and this branch over generated formulas holding percent runs (bare, spaced,
  long, beside every operator and operand kind), run as `yarn -s tsx <harness> <base tree> <branch tree> <seed>
  <count>`: every difference was a malformed formula answered through its leftover rewrite text.
