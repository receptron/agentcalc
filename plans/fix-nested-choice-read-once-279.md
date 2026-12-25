# Nested choice read once under list readers (part of #279)

## Problem

`=SUM(IF(TRUE,IF(RANDARRAY(1,A2)<0.2,1,2),0))` calculated `RANDARRAY` twice and answered from the second table, where
`=SUM(IF(RANDARRAY(1,A2)<0.2,1,2))` calculates it once. The inner choice keeps its deciding tables only in a scope that
reads that choice. The list readers open a scope only when their written argument hands its operands on, and the outer
`IF(TRUE,…,0)` does not, so the reader followed the outer choice to the inner one with no scope.

## Rule

What is PERMITTED, all else as before: a list reader (SUM and the other `collectArgumentValues` readers, AND, OR, XOR)
following one choosing call (IF, IFS, CHOOSE, SWITCH, IFERROR, IFNA, as `answersChosenArgument` lists) to its chosen
argument reads that argument in a scope of its own when the argument hands its deciding operands on
(`followsToHandingChoice`). The reader already calculates the chosen argument and nothing else, so the scope serves
that occurrence only.

## Left out

- Whole-argument readers (SINGLE, ROWS, AGGREGATE's k, COUNTA, COUNTBLANK) resolve a reference through a choice and
  then calculate the written argument again. Moving their scope is unsafe where the outer choice may pick another
  occurrence on the second pass (Codex's counterexample `SINGLE(IF(RAND()<0.2,X,X))`), so they draw as before.
- LET and picking calls (XLOOKUP, TAKE…) are not choosing calls, so what they answer is read as before.
- The rewritten-choice pin in `test_decidingOperandsReadOnce.ts` is a different mechanism.

## Verification

- `tests/engine/test_decidingOperandsReadOnce.ts`: outers IF, CHOOSE, IFS, SWITCH (match and default), nested, mixed
  case and brackets under SUM, AVERAGE, MAX and XOR draw once and answer from the first table; two occurrences draw
  their own; SINGLE draws as before.
- `tests/engine/test_decidingOperands.ts`: `followsToHandingChoice` in both directions.
- Old (main) and new compared over generated deciders, outers and readers: non-volatile formulas never differ, and
  every changed volatile formula answers, with as many draws, as main answers the formula with the outer choice
  replaced by what it chooses.
