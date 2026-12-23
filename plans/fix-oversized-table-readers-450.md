# fix: the repeated-measures and multivariate tests on a reference too large to lay out (part of #450)

## Problem

`ANOVA.RM`, `MANOVA`, `BOXM.TEST`, `HOTELLING.TEST` and `MAUCHLY.TEST` read their tables through `cellGrid`, which
lays a reference out whole. On a reference of billions of places, such as `S!A1:XFD262144` on a nearly empty sheet,
laying it out throws and the cell answers `#ERROR!`, where `S!A1:B2` answers a refusal (`#VALUE!` for a block that must
be a line).

## Change

- `src/engine/functions/oversizedBlock.ts` (pure): `gridUnlessOversized` keeps the stored cells of a reference past the
  engine's layout cap (`isTooLargeToLayOut`) and lays out every other one exactly as before; `oversizedLineOf` is
  `#VALUE!` for such a block (it can never be one row or one column); `laidOutRows` is `#NUM!` for it, the engine's
  answer wherever a table is too large to lay out (`alignedRows`, `blockCompleteRows`).
- `table-args.ts`: `cellGridUnlessOversized` reads an argument that way.
- `repeated-measures.ts`, `multivariate-tests.ts`: the five handlers read through it. The first error cell
  (`blockFirstError`) and every check before the table is read keep their order.

## Decision

A table too large to lay out answers `#NUM!` rather than whatever the dense read would answer over its stored rows:
the dense read cannot run there, and `#NUM!` is what the other readers of such a table answer.

## Left out

- The other half of #450: a one-row or one-column reference past the sheet is still laid out before a series
  function's point cap.
- Other readers of `cellGrid` were not swept.

## Verification

A throwaway comparison of main and this branch over generated sheets, each of the five functions with ranges inside
the sheet and whole columns past it (not too large to lay out), gave identical answers.
