# Fix: the sample tests on a reference too large to lay out (part of #722)

## Problem

The sample tests read their ranges through `readRanges` (hypothesis-tests.ts), or through their own blank-aware read:
`T.TEST` (distributions.ts), `TOST` (tost.ts), and the sample of `KS.TEST` against a distribution, `KS.1SAMP` and
`DIST.FIT` (`numbersAt` in distribution-fit-args.ts). Each laid the reference out, so a huge, mostly blank reference
such as `S!A1:XFD262144` answered #ERROR!.

## Fix

- `readSides` (pairSides.ts) reads the first `count` arguments as `pairSide` does: a reference too large to lay out is
  kept as its stored cells, anything else is read blank-aware as before. The first error cell among them, in argument
  order, is the answer.
- `readRanges` reads through `readSides` and hands back the stored values of an oversized side. Its consumers want
  only a sample's numbers, which the stored cells hold.
- The readers that pair samples by position read the sides themselves:
  - `CHISQ.TEST` compares the shapes by `sizeOf` and pairs with `pairedSides`;
  - `WILCOXON.TEST`'s differences, paired `COHEN.D` / `HEDGES.G` and paired `T.TEST` pair with `pairedSides`;
  - `blocksOf` (`FRIEDMAN.TEST`, `NEMENYI.TEST`) reads every side at the places the first keeps, since a place the
    first leaves blank holds no block.
- `TOST` reads its samples as `T.TEST` now does; `numbersAt` reads its sample through `pairSide`.
- `rangeNumbers` takes a readonly list, so a laid-out side is not copied.

## Left out

The cross-tab and reliability readers and the cumulative readers of #722 follow in their own PRs. The one-value slots
are #736.

## Unchanged on ordinary inputs

A side that is not too large to lay out is read by the same reader and reaches the same code as on main. An
old-against-new run of generated sample-test formulas on generated sheets gave identical answers.

## Tests

`tests/engine/test_sampleTestsOversized.ts`: each test's answer on an empty huge reference; the numbers of a huge
reference against the same cells inside the sheet; place-by-place pairing against staggered stored cells; a small
table whose stored cells hold fewer values than the other side's, so only pairing by place answers; the first error
cell. The shared sheets moved to `tests/engine/oversizedSheets.ts`.
