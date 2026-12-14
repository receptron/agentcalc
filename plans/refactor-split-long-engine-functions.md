# Split the long functions in src/engine

## Goal

Bring the engine's long functions under the max-lines / complexity limits by naming their steps, with no change in
behaviour. Tests are left as they are.

## Scope

- `evaluator.ts` `evaluateNamed`: argument checks, handler context, simple calls, call stepping, reference reads and
  arithmetic become module-level functions.
- `rangeReading.ts`, `sheetEvaluation.ts`, `sheetFinish.ts`, `sheetSpills.ts`: each long function split into named
  steps.
- `calculator.ts` `openSheet`: helpers extracted; still over the limit (deferred, below).

## Proof of behaviour preservation

A differential harness ran the old engine (origin/main) and the new one side by side over generated workbooks
(formulas, spills, INDIRECT / SEQUENCE shapes, format-only cells, sparse sheets) and compared every cell's value
and format: no mismatch and no throw over several seeds. Breaking each split file on purpose made the harness report
mismatches, so it does exercise the moved code.

## Deferred

`openSheet` shares one sheet session among many closures; splitting it safely needs that session made an object
first. Logged as deferred in the ever-better log.
