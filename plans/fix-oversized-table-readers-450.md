# fix: the repeated-measures and multivariate tests on a reference too large to lay out (part of #450)

## Problem

`ANOVA.RM`, `MANOVA`, `BOXM.TEST`, `HOTELLING.TEST` and `MAUCHLY.TEST` read their tables through `cellGrid`, which
lays a reference out whole. On a reference of billions of places, such as `S!A1:XFD262144` on a nearly empty sheet,
laying it out throws and the cell answers `#ERROR!`, where `S!A1:B2` answers a refusal (`#VALUE!` for a block that must
be a line).

## Change

- `src/engine/functions/oversizedBlock.ts` (pure): `gridUnlessOversized` reads the stored cells of a reference only
  when its written size passes the engine's layout cap (`isTooLargeToLayOut`), keeps them when they have no fillers,
  and lays out every other reference exactly as before, without reading it twice; `oversizedLineOf` is `#VALUE!` for
  such a block (it can never be one row or one column); `laidOutRows` is `#NUM!` for it.
- `table-args.ts`: `cellGridUnlessOversized` reads an argument that way, sizing it from its written bounds; a name or
  other reference with no bounds is laid out as before.
- `repeated-measures.ts`, `multivariate-tests.ts`: the five handlers read through it. The first error cell
  (`blockFirstError`) and every check before the table is read keep their order.

## Decision

A table too large to lay out answers `#NUM!`, after every earlier check of its function, rather than whatever the dense
read would answer over its stored rows: the dense read cannot run there. These handlers use the same cap as
`alignedRows` and `blockCompleteRows`, which answer `#NUM!` past it too, though `blockCompleteRows` does so only where a
complete row survives.

## Left out

- The other half of #450: a one-row or one-column reference past the sheet is still laid out before a series
  function's point cap.
- Other readers of `cellGrid` were not swept.

## Verification

A throwaway comparison of main and this branch over generated sheets, each of the five functions with ranges inside
the sheet and whole columns past it (not too large to lay out), gave identical answers.
