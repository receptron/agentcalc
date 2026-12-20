# Fix: reading a deeply grouped operand beside `:` without recursion as deep as its brackets (#343)

## Observed

`withRangeOperandBracketsDropped("ROWS(" + "(".repeat(2000) + "A1" + ")".repeat(2000) + ":IF(1,A2,Sheet2!A1))")`
throws `RangeError: Maximum call stack size exceeded` when it is the first call in a fresh process
(`node --test --test-name-pattern="deeply grouped" tests/engine/test_rangeOperandBrackets.ts` fails every run). In the
full file it passes because the tests before it have warmed the same functions into optimized code with smaller stack
frames; whether that has happened by the time the test runs depends on timing, hence the flake on a loaded machine.

In a cell the throw is caught and the cell answers `#ERROR!` ("Maximum call stack size exceeded").

## Root cause

`rangeOperands.ts` reads a bracket group by reading what it holds: `bracketedKind` → `wholeOperands` →
`unpairedOperand` → `bracketedKind` again for the group inside, one stack level per pair of brackets, each level slicing
the tokens again. `bracketedEnds` → `sheetedEnds` → `operandEnds` → `bracketedEnds` does the same when a chain naming
a sheet is written on its sheet.

## Scope

- In: a group holding nothing but one group (spaces aside) means what the inner group means, so both walks start from
  the innermost such group (`innermostGroup.ts`, pure). No recursion as deep as the brackets, one slice.
- In: the same deep input's other walks in these two files: `operandStartingAt` recursing once per sign
  (`----A1`) becomes a loop; `withAllDropped` recursing once per dropped pair becomes a loop.
- Out: a chain nested in a chain (`((A1):B2):C3`, `A1:(A1:(…))`): the walk still recurses per level. Its time grows
  steeply with depth, and a deep enough one still runs out of stack (to be filed separately, both together). #286 (cubic time on long flat chains) is not
  touched: the per-pass rereading it describes stays.
- Out: the parser and evaluator. They overflow on deep brackets too, and the cell catches it and answers `#ERROR!`;
  that is the engine's existing answer for a formula too deep to read, left as it is.

## Tests

- Deterministic: a grouped operand far deeper than the stack allows the old walk, in both rewrites and in
  `rangeChains`; deep signs; a deep chain of dropped pairs.
- Property, from the differential harness's generator: wrapping a bracketed operand in more brackets and spaces leaves
  its chain's operand kinds, the sheets they name and `chainSheet` unchanged. Not the rewrites: a spaced group beside
  a call naming a sheet keeps its brackets on purpose.
- A chain naming no sheet drops its brackets one pair per pass: checked in a child process with a small stack.
- Differential (not kept): old and new files side by side over generated formulas, identical wherever the old one
  did not overflow.
