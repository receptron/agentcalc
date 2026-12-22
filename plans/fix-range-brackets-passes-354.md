# Dropping brackets beside `:`: remember large nested groups and enclosing brackets (part of #354, part of #286)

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

- `bracketPartners.ts` (new, pure apart from the memo maps it is handed): `partnerScan`, main's scan for a bracket's
  partner; `scannedPartner`, the same answer remembered when the pair is far apart (`REMEMBERED_SPAN`), so a bracket
  looked up again answers at once;
  `scannedEnclosing`, the `(` holding a token by main's scan back, which stops at a token whose answer is known with
  every bracket between closed. A lookup never reads more tokens than main's scan; no table of the whole formula is
  built.
- `rangeOperands.ts`: one `Reading` a call (`rangeChains`, `wholeReference`, `isRangeWithNonReference`,
  `loneSheetSpans`, `insideCalls`): far partners and large groups' kinds, keyed by index in the array read. Only a read
  inside a group's content (`nested`) uses the memo: a group there is read again by every chain around it, while the
  formula's own chains read each operand once, so at the top the plain scan runs and nothing is written. A group
  inside another can still be read again when it is below `REMEMBERED_SPAN`, and a chain's enclosing scan still starts
  each pass.
  A slice is read with `base`, where it starts in the array, so a remembered partner is accepted only inside the slice,
  as the scan on the slice finds it. The caller (`unpairedOperand`) answers a group's kind from the memo, else
  `bracketedKind` reads it; `wholeRun` is read inline in `wholeOperands`, so a chain nested in its operand recurses
  through no more frames a level than on main and a deep nest overflows the stack no earlier (bisected in fresh
  processes). `innermostGroup` is main's.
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
  fails the test instead of hanging the run; `test_bracketPartners.ts` checks both functions against the plain scan,
  over generated token runs looked up in shuffled order and through slices, so remembered answers are exercised, and
  pins a remembered partner outside a slice on either side and a scan back stopping at a sibling (counted token
  reads); dropping either slice bound or the stop fails it.

## Left open

- #354: a pass over a nested chain still reads each level's content (`hasTopLevelValueOperator`, the slices), so the
  rewrite is polynomial, not near linear, and a nested chain takes a pass per level.
- #286: the flat families still take a pass per bracket pair, quadratic in their length.
