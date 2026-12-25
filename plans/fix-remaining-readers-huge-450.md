# fix: the remaining readers on a reference too large to lay out (part of #450)

## Problem

CURVEFIT's start values, SURVREG, MIXEDLM (and MIXEDLM.RANDOM), PARTIAL.CORREL, DUMMIES and PADJUST lay a reference
out whole. On a reference of billions of places, such as `S!A1:XFD262144` on a nearly empty sheet, that throws and the
cell answers `#ERROR!`.

## Rule (settled with Codex on #450)

The #608 rule, per reader. A direct reference past the layout cap, whose sheet the calculation reads as stored cells, is kept as its stored cells (`cellGridUnlessOversized`).
Each check that comes before the numbers keeps its answer and its order. Where the numbers would next be read as a
table, the answer is `#NUM!`, the layout cap. Such a block is never one row or one column.

- CURVEFIT initial: its first error cell, else `#VALUE!` (no such block holds one cell per parameter).
- SURVREG: covariates, durations and events read in that order. `#N/A` when covariates' height, durations' count and
  events' count differ, then the first error cell of durations, events and covariates, then `#NUM!`.
- MIXEDLM, MIXEDLM.RANDOM: the first error cell over every argument, has_header, y or groups not one column
  `#VALUE!`, heights `#N/A`, reml, then `#NUM!`.
- PARTIAL.CORREL: each argument's first error cell in turn, x's and y's counts against the covariates' height `#N/A`,
  then `#NUM!`.
- DUMMIES: its flags, then `#VALUE!` (not one column), ahead of any error cell, as for a laid-out block.
- PADJUST: method and third argument, then the p-value checks over the stored cells (they skip blanks), then `#NUM!`.
  An empty block is `#CALC!`.

Where a dense all-blank block of matching size answers `#DIV/0!` (SURVREG, MIXEDLM, PARTIAL.CORREL), the cap wins,
as in #608: the reader stops before it inspects blanks or builds the numeric table.

## Change

- `cellBlock.ts`: `blockCount`, a block's places read as one line.
- `curvefit.ts`, `survreg.ts`, `mixedlm.ts`, `partial-correlation.ts`, `dummies.ts`, `padjust.ts`: read through
  `cellGridUnlessOversized` (CURVEFIT through `gridUnlessOversized` around its `gridArg`) and apply the rule.

## Verification

- `tests/engine/test_remainingReadersOversized.ts`: the formulas on an empty sheet, tall sheets just past the cap
  with matching lengths (the cap, error cells in argument order, reml), PADJUST's checks over stored cells, and
  `gridReadUnlessOversized` beside a missing sheet through a stub context. The evaluator answers a missing sheet's
  `#REF!` after the handler, so a formula test cannot see the reader's own guard.
- A throwaway differential of the base and this branch over generated small sheets and every changed function, run
  with `yarn -s tsx <harness> <seed> <count>`.

## Left out

- `pointsArg`'s length check before laying a line out: a separate PR under #450.
- A computed argument answering such a reference: #645.
- A sheet storing more cells than the cap: the calculation runs out of memory before any reader.
