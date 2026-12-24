# fix: find a `&` operand's sibling groups in one pass (#519)

## Problem

`topLevelGroups` (concatPrecedence.ts) searched from the start of the expression for each group's closing
bracket, and `translateGroups` copied its growing pieces array once per group. An operand beside a `&` with many
sibling groups (`=POWER(1,1)+…+POWER(1,1)&2`) cost time quadratic in the number of groups.

## Change

- `topLevelGroups` walks the places once. A top-level `(` is pending, and the next top-level `)` closes it. After a
  top-level `(` the depth stays positive until a top-level `)`, so this pairs exactly what the per-group search paired.
- `translateGroups` builds its pieces with one `flatMap` and joins them once.

## Proof

- Old and new `topLevelGroups`, `concatOperands`, `concatToSum` and `joinedOperands` compared over generated
  expressions (brackets, quotes, escapes, `&`, unpaired brackets), three seeds: no difference.
- tests/engine/test_concatGroups.ts keeps the generator and the property (each top-level `(` paired with the
  next top-level `)`), and reads and translates thousands of sibling groups within a time budget the old code exceeds.

## Scope

Only the concat reader's group search. The evaluator's per-call work on a long chain of calls (the range-operand
colon search, per-group string rebuilds) is a separate cost.
