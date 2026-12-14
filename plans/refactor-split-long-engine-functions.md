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

## Recursion depth

A formula chain (`=A2+1` down a column, or `=SUM(A2:A2)`) recurses through `evaluateNamed`, the raw-value reader and
`resolveFormulaCell` once per cell, so every frame a split adds on that path shortens the longest chain the engine can
calculate before the stack runs out. Review found the first split added such frames (a forwarding arrow, a wrapper around
the raw-value reader, and helpers around the handler call and the cell reads). They are gone: the handler call and the
cell reads stay in `evaluateNamed`, the reader is returned by its factory, and `resolveFormulaCell` is reached through a
getter. The second round found the same class in other chain shapes: the spill readers are bound to their state rather
than wrapped, and the call scan is a generator that hands each call back to `evaluateNamed` to evaluate.
`tests/engine/test_recursionDepth.ts` pins the frames one level adds for each chain shape, so a split that adds one fails
there.
