# Dropping brackets beside `:`: read each group once a pass (part of #354, part of #286)

## Problem

`withRangeOperandBracketsDropped` drops one bracket pair a pass and reads every chain again each pass. Within one
pass, two pieces of work were repeated:

- A bracket group's kind (`bracketedKind`) reads the group's content as a whole operand or chain, which reads every
  chain inside it, each of whose bracketed operands is read again. A chain nested in its left operand,
  `(((A1):B2):B2):B2…`, was read again by every level around it: time exponential in the depth (#354).
- `standsAlone` scanned back from each chain to the bracket holding it (`enclosingOpen`), once per chain per pass: in
  a call holding many chains that name a sheet, followed by bracketed terms, the scans made each pass quadratic (#286's
  `SUM(A1:IF(1,A1,S!B1),…)+(A1):B2…`).

## Decision (Codex consult, recorded on the PR)

Keep main's pass loop, its one-pair-a-pass order and its recursion shape; only stop repeating work inside a pass. No
batching of drops (what #383 tried and did not converge on), no read-ahead, no bound on the formula's length.

## Implementation

- `bracketPartners.ts` (new, pure): each bracket's partner in one scan, round and curly brackets apart, as a scan from
  the bracket counting only its own kind finds it; and `enclosingOpens`, the `(` holding each token.
- `rangeOperands.ts`: one `Reading` a call (`rangeChains`, `wholeReference`, `isRangeWithNonReference`,
  `loneSheetSpans`, `insideCalls`): the partners of the array read and each group's kind, keyed by the group's first
  index in that array. A slice is read with `base`, where it starts in the array, so a bracket's partner is accepted
  only inside the slice, as the scan on the slice found it. `bracketedKind` reads a group once and then answers from
  the memo; `innermostGroup` takes the partners instead of pairing the group's brackets again.
- `rangeOperandBrackets.ts`: the enclosing table once a pass, built only when a chain asks (`passContext`).
- A bracket's partner, and a chain's enclosing bracket, are found by scans paid from a budget of as many steps as the
  array holds; once it is spent the table is built and answers from then on. Scans and table together cost at most
  twice the length, and a formula whose brackets lie close to their partners builds no table, as main built none.
- The memo is checked by the caller (`unpairedOperand`) and `wholeRun` is read inline in `wholeOperands`, so a chain
  nested in its operand recurses through no more frames a level than on main: a deep nest overflows the stack no
  earlier than main's (bisected in fresh processes).

## Verification

- Old against new: main's three files copied aside, run beside the new ones over seeded generated formulas (chains,
  nested chains with sheets, spaces and every operator beside them, crossed and unbalanced brackets, random
  insertions and deletions): `withRangeOperandBracketsDropped`, `withSheetedChainsWritten` (known and unknown sheet),
  `rangeChains`, `wholeReference`, `loneSheetSpans`, `isRangeWithNonReference`, `insideCalls`, `joinedOnSheets`. No
  difference. The comparison caught a memo keyed without the slice's base and an offset off by one.
- #383's round-6 regression families (crossed brackets with arithmetic, nested calls, a long space prefix): the same
  answers as main, a stack overflow included where main overflows, in time no worse.
- Kept tests: the deep nested rewrites run in a child process stopped at a deadline, so a rewrite gone exponential
  fails the test instead of hanging the run; `test_bracketPartners.ts` (both functions against a scan from each token, over generated token runs, and
  pinned cases), and deep left- and right-nested chains with their rewrites asserted.

## Left open

- #354: a pass over a nested chain still reads each level's content (`hasTopLevelValueOperator`, the slices), so the
  rewrite is polynomial, not near linear, and a nested chain takes a pass per level.
- #286: the flat families still take a pass per bracket pair, quadratic in their length.
