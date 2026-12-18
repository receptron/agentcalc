# fix: dropping brackets beside `:` no longer takes time cubic in a long chain (#286)

Behaviour-preserving: which brackets go, and in which order, is unchanged.

## Where the time went

`withAllDropped` drops one pair of brackets per pass and reads every chain again, so the passes grow with the number of
bracketed operands. Each pass should cost the formula's length, but three helpers cost the formula's length per call:

- `pairedBracket` (rangeOperands.ts) built an array of every index from its bracket to the end of the formula before
  looking for the pair, and it is called for every bracketed operand and call of every chain.
- `argumentsClose` sliced the formula from the call to its end, and `enclosingOpen` from its start to the chain.

So each pass cost the square of the length, and the whole rewrite its cube. A CPU profile of the issue's two families
put nearly all of the time in `pairedBracket`.

## Change

Each of the three scans the tokens in place and stops where the old one's `find` / `findIndex` / `findLastIndex`
stopped, over the same range in the same direction, so it answers the same index. A pass now costs the formula's
length, and the rewrite the square of it.

## Verification

- Old against new: the old rangeOperandBrackets.ts and rangeOperands.ts, copied into untracked siblings, run beside the
  new ones over seeded generated formulas (`tests/engine/rangeChainFormulaGenerator.ts` and the existing
  `generatedBracketedRange`), comparing the whole output of `withRangeOperandBracketsDropped`,
  `withSheetedChainsWritten`, `joinedOnSheets`, `rangeChains`, `wholeReference`, `loneSheetSpans`, `insideCalls` and
  `isRangeWithNonReference`, plus the issue's families and others at several lengths: no difference.
- Each edited line was mutated in turn and the comparison found differences for every mutation; the generator gained
  the two-operand chains with a call naming a sheet, and a closed group before such a chain, after the first sweep
  showed it blind to `argumentsClose` and `enclosingOpen`.
- Kept: the generator, with two properties over it (only brackets and spaces inside them are left out, as many `(` as
  `)`; a second rewrite changes nothing), and a time budget on the issue's two families far above the new time and far
  below the old.

## Left as it is

The passes still number one per pair of brackets, so the rewrite is quadratic, not linear. Making it linear means
reading again only the region a drop touches and keeping every other chain's reading. That holds only where a drop
cannot change another chain: no LET or LAMBDA a drop could leave uncalled, no chain nested in another's operand, no
token beside the dropped pair that a neighbour reads (`(B2)(C1)` turns into a call once the brackets go), no
argument list opening just after it. Within one long chain it also needs the operand's pairing and span of sheets to
stay as they were. Each of those needs its own guard and its own generated inputs before it could be shown identical.
