# Dropping brackets beside `:`: remember nested groups' kinds and enclosing brackets (part of #354, part of #286)

## Problem

`withRangeOperandBracketsDropped` drops one bracket pair a pass (or, in one pass, every group of the chains that stand
as written, `withStandingDropped`) and reads every chain again each pass. Within one
pass, two pieces of work were repeated:

- A bracket group's kind (`bracketedKind`) reads the group's content as a whole operand or chain, which reads the
  chains inside it, whose bracketed operands can be read again. A chain nested in its left operand,
  `(((A1):B2):B2):B2…`, was read again by every level around it: time exponential in the depth (#354).
- `standsAlone` scanned back from each chain to the bracket holding it (`enclosingOpen`), once per chain per pass: in
  a call holding many chains that name a sheet, followed by bracketed terms, the scans made each pass quadratic (#286's
  `SUM(A1:IF(1,A1,S!B1),…)+(A1):B2…`).

## Decision (Codex consult, recorded on the PR)

Keep main's pass loop, its order of drops (one pair a pass, the standing chains' groups at once) and its recursion
shape; only cut the repeated reads inside a pass. No
batching of drops (what #383 tried and did not converge on), no read-ahead, no bound on the formula's length.

## Implementation

- `rangeOperands.ts`: a `Reading` threads through the reads that recurse (`operandRuns`, `unpairedOperand`,
  `bracketedKind`, `wholeOperands`): `kinds`, the kind of each group spanning `REMEMBERED_SPAN` tokens or more read
  inside one top-level group's content, and `base`, where the tokens a read holds start in that content. A group there
  can be read again by the chains around it (by every level of a left nest); the caller (`unpairedOperand`) answers it from the memo, else `bracketedKind`
  reads it. The formula's own chains read each operand once, so a top-level read carries no map (`TOP_READING`, no
  allocation for slices); a map is made on entering a top-level group's content long enough to hold such a group, and
  each top-level group has its own, so two top-level groups holding the same descendants read them apart. Partner scans stay main's
  (`pairedBracket` unchanged): only group kinds are shared, and only among nested reads; a near group or a pair a
  top-level probe and its run both scan is read again. `wholeRun` is read inline in `wholeOperands`, so a chain
  nested in its operand recurses through no more frames a level than on main: in fresh, cold processes a deep nest
  overflows no earlier than on main. After warm-up the depth reached depends on how V8 optimises these functions, and
  is not ordered: see Left open. `innermostGroup` is main's.
- `enclosingBracket.ts` (new, pure apart from the memo it is handed): `scannedEnclosing`, the `(` holding a token by
  main's scan back, which stops at a token whose answer is known with every bracket between closed, so it never visits
  a token main's scan does not. It keeps the answered indices in order (appended at once when a scan comes after them
  all, else inserted by binary search), passes a closed group by main's plain scan, and keeps the nearest answered
  index at or below the next token at hand, searching again, among only the positions it jumped, when a passed group jumped over it; so it looks an
  answer up only at a token that has one and never visits the answers inside a group it passes.
- `rangeOperandBrackets.ts`: `scannedEnclosing` with a memo per pass (`passContext`, built only when the pass has a
  chain) in place of the backward scan per chain.

## Verification

- Old against new: main's three files copied aside, run beside the new ones over seeded generated formulas (chains,
  nested chains with sheets, spaces and several operators beside them, crossed and unbalanced brackets, random
  insertions and deletions): `withRangeOperandBracketsDropped`, `withSheetedChainsWritten` (known and unknown sheet),
  `rangeChains`, `wholeReference`, `loneSheetSpans`, `isRangeWithNonReference`, `insideCalls`, `joinedOnSheets`. No
  difference. The comparison caught a memo keyed without the slice's base and an offset off by one.
- #383's round-6 regression families (crossed brackets with arithmetic, nested calls, a long space prefix), Node 26 on
  macOS, one process after the preceding cases: the same answers as main where both finish, in time no worse; some
  deep crossed and sheet nests that overflow on main finish on this branch.
- Kept tests: the deep left-nested rewrites run in a child process stopped at a deadline, so a rewrite gone exponential
  fails the test instead of hanging the run; `test_enclosingBracket.ts` checks `scannedEnclosing` against the plain
  scan back over generated token runs looked up in shuffled order, and pins a scan stopping at a sibling (counted
  token reads) and counts its memo lookups (one at most a scan); dropping the stop, or looking up at every token, fails it. `test_rangeOperandBrackets.ts` counts, through the rewrite itself, the
  reads of a token before many sibling chains: a memo per chain instead of per pass fails it. Bypassing the kind memo, or keying it one token off, fails the nested
  rewrite tests; keying it without `base` fails `test_rangeOperands.ts`'s two same-index groups of different kinds.

## Left open

- #354: a pass over a nested chain still reads each level's content (`hasTopLevelValueOperator`, the slices), so the
  rewrite is polynomial, not near linear, and a nested chain whose brackets go takes a pass per level.
- #286: the flat families still take a pass per bracket pair, quadratic in their length. Within a pass the enclosing
  scan passes a closed group by main's plain scan and searches the memo's positions only when that group held an
  answer, and then only among the positions the group spans, so its memo work grows with the answers a group
  holds, not with the pass.
- Stack depth after warm-up: on main and on this branch, the deepest nest read after many shallow ones varies with V8's
  optimisation of the recursive readers, by far more than the frames this change saves or adds (adding one unused
  numeric parameter to main's four recursive readers moves it as much). Run
  `node --import tsx <script>` with 1500 reads of depth 12 and then one deep read, a fresh process per depth, to
  compare; the remedy is reading nested chains without recursion, outside this change.
