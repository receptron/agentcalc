# Dropping brackets beside `:`: one kind memo for the formula's chains, and no re-read of a remembered first operand (part of #354)

## Problem

After #433 a chain nested in a bracketed left operand, `(((A1):B2):B2)…:B2`, is no longer exponential in the depth,
but still grows with about the fourth power of it: the rewrite takes a pass per level, and each pass was cubic.

- `rangeChains` read with no memo (`TOP_READING`), so each of the formula's nested chains read its left group's kind
  from scratch, starting a fresh memo inside it.
- Reading a group's kind (`bracketedKind` → `wholeOperands`) looks for a run covering the group's content.
  `operandRuns` found it by reading every run in the content, the chains nested inside the content's first operand
  included, only to discard all but the run starting at the content's first token.

## Decision (Codex consult, posted on the PR)

Keep main's pass loop, its one-pair-a-pass order, its run order and its recursion shape; only remove repeated reads
inside a pass. No batching of passes (#286 stays open), no memo kept across passes, no table of bracket partners.

## Implementation (`src/engine/rangeOperands.ts`)

- `rangeChains` hands `operandRuns` one fresh kinds map for the call (none for a formula too short to hold a group worth
  remembering), keyed by the index of a group's `(` in the
  formula's tokens (`base` 0). A group's kind depends only on its own tokens, and a `(` pairs with one `)` scanning
  either way, so the index names one group in every slice.
- `wholeRunStart`: the scan for the run covering a content starts past the content's first operand when that operand is
  a `(` group whose kind the map already holds and no `{` or `}` stands in it. Inside such a group every `(` pairs
  inside, so a run begun at a `:` in it starts after the content's first token (never the covering run) and ends inside
  it (never moves the scan past the group). Runs from later `:` are read as before.
- The scan's start travels in the `Reading` (`from`), so the recursive `operandRuns` call takes main's two arguments,
  and `operandRuns` reads with loops rather than `forEach` and `map`, so the recursive path (`operandRuns` →
  `unpairedOperand` → `bracketedKind` → `wholeOperands`) holds two fewer JavaScript callback frames a level than main's.
  Cold without preceding work, and under `--jitless`, a deep right nest reaches deeper than on main. After warm-up the
  depth reached is not ordered: main's own grows with the work before the descent, which compiles its readers, so a
  formula whose long left nest precedes a deep right nest can reach deeper on main (Codex round 2, settled in-round).
- The skip is taken only for a remembered group: otherwise the scan reads the nested chains inner first as main does,
  filling the memo, so a group wrapping a deep nest (`A1:((…(A1):B2…))`) does not recurse once per level where main
  did not.

## Verification

- Old against new: main's `src/` copied aside and run beside the new over `corruptedChainFormula` (left nests alone,
  inside calls, groups and the right of a chain, side by side; atoms with crossed `{`/`}`; random bracket and `:`
  insertions and deletions): `withRangeOperandBracketsDropped`, `rangeChains`, `wholeReference`,
  `isRangeWithNonReference`, `loneSheetSpans`, `withSheetedChainsWritten` (sheet unknown and known). Count and seeds in
  the PR. Mutations: starting the scan one token later is caught; dropping the `{`/`}` check is not reached by the
  generator (argued: where a run begun inside the first operand consumes an array crossing out of it, the scan never
  reaches the `:` after the operand, so its kind is not remembered there), nor is dropping the remembered-group
  condition, which changes stack use, not answers.
- Kept: `tests/engine/test_nestedRangeChains.ts` — the generator with the property that a bracketed operand is a
  reference exactly when `wholeReference` reads its innermost content as one (red under the late-start mutation), the
  rewrite's idempotence on formulas as written (a corrupted one can leave tokens a dropped bracket joins, on main too), and a depth-240 left nest in a child stopped at a deadline (main's quartic rewrite and the
  rewrite without the shared map both exceed it).

## Left open

- #354: the rewrite still takes a pass per level, and each pass rereads each top-level chain's operands (partner scans,
  slices), so a left nest is about cubic in its depth, not near linear. A right nest takes the same time as on main.
- #286: the flat families still take a pass per bracket pair.
