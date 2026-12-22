# Dropping brackets beside `:`: remember nested groups' kinds and enclosing brackets (part of #354, part of #286)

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

Keep main's pass loop, its one-pair-a-pass order and its recursion shape; only cut the repeated reads inside a pass. No
batching of drops (what #383 tried and did not converge on), no read-ahead, no bound on the formula's length.

## Implementation

- `rangeOperands.ts`: a `Reading` threads through the reads that recurse (`operandRuns`, `unpairedOperand`,
  `bracketedKind`, `wholeOperands`): `base`, where the tokens a read holds start in the array first read, and `kinds`,
  the kind of each group spanning `REMEMBERED_SPAN` tokens or more read inside a group's content, by index in that
  array. A group there is read again by every chain around it; the caller (`unpairedOperand`) answers it from the
  memo, else `bracketedKind` reads it. The formula's own chains read each operand once, so a top-level read carries
  no map (`TOP_READING`) and the map is made on entering the first group's content. Partner scans stay main's
  (`pairedBracket` unchanged): only group kinds are shared, and only among nested reads; a near group or a pair a
  top-level probe and its run both scan is read again. `wholeRun` is read inline in `wholeOperands`, so a chain
  nested in its operand recurses through no more frames a level than on main and a deep nest overflows the stack no
  earlier (bisected in fresh processes). `innermostGroup` is main's.
- `enclosingBracket.ts` (new, pure apart from the memo it is handed): `scannedEnclosing`, the `(` holding a token by
  main's scan back, which stops at a token whose answer is known with every bracket between closed, so it never reads
  more tokens than main's scan.
- `rangeOperandBrackets.ts`: `scannedEnclosing` with a memo per pass (`passContext`) in place of the backward scan per
  chain.

## Verification

- Old against new: main's three files copied aside, run beside the new ones over seeded generated formulas (chains,
  nested chains with sheets, spaces and every operator beside them, crossed and unbalanced brackets, random
  insertions and deletions): `withRangeOperandBracketsDropped`, `withSheetedChainsWritten` (known and unknown sheet),
  `rangeChains`, `wholeReference`, `loneSheetSpans`, `isRangeWithNonReference`, `insideCalls`, `joinedOnSheets`. No
  difference. The comparison caught a memo keyed without the slice's base and an offset off by one.
- #383's round-6 regression families (crossed brackets with arithmetic, nested calls, a long space prefix): the same
  answers as main, a stack overflow included where main overflows, in time no worse.
- Kept tests: the deep nested rewrites run in a child process stopped at a deadline, so a rewrite gone exponential
  fails the test instead of hanging the run; `test_enclosingBracket.ts` checks `scannedEnclosing` against the plain
  scan back over generated token runs looked up in shuffled order, and pins a scan stopping at a sibling (counted
  token reads); dropping the stop fails it. Bypassing the kind memo, or keying it one token off, fails the nested
  rewrite tests.

## Left open

- #354: a pass over a nested chain still reads each level's content (`hasTopLevelValueOperator`, the slices), so the
  rewrite is polynomial, not near linear, and a nested chain takes a pass per level.
- #286: the flat families still take a pass per bracket pair, quadratic in their length.
