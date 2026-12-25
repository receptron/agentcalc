# OFFSET reads an INDEX base that draws once (part of #279)

## Problem

`=OFFSET(INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)),0,0)` drew twice and moved from the cell the second draw picked.
`offsetReference` (`referenceCalls.ts`) first reads its base for the error it may be (`rangeArgumentError` →
`computedRangeError` → `indexCallReference`), then reads it again for the cell it moves from (`offsetBase` →
`referenceNamedBy` → `indexCallReference`). The same happens for an INDEX over one range whose position draws, and
for every reader of such an OFFSET (`SUM`, `ROW`, `CELL`, `LET`, `MAP`).

## Change

What is PERMITTED, all else refused: within one OFFSET call, the base takes the reference its error check read, when
that check read one (an INDEX call written as the base, `indexCallReference` naming a reference or an error code) and
the base is that same text.

- `offsetReading` notes what `indexCallReference` named for the base; `offsetReference` hands `offsetBase` a
  `referenceOf` that answers for that text with the note and asks the caller's `referenceOf` for anything else.
- Where the caller gives no `referenceOf`, OFFSET still reads no call as its base, as before.
- Each OFFSET call notes afresh, so two OFFSETs written alike, or one called by a LAMBDA per element, draw once each.

## Left out

- An INDEX taken element by element (an array of positions) as OFFSET's base names no reference, and is still drawn
  twice: OFFSET answers `#VALUE!` when both draws pick an area that exists, and the error a draw picks otherwise
  (`IF(RAND()<0.5,1,3)` can answer `#REF!`). It needs the #572 keep under a scope on OFFSET's base.
- TRIMRANGE over an INDEX area, error areas and bare-range positions: the following INDEX-area pieces on #279.
- An OFFSET whose reference is computed through a choice answers `#VALUE!` as a range end, drawing or not: #638.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: OFFSET over a picked INDEX whose area or position draws, its error, its
  reference readers, and two OFFSETs written alike. Without the change these fail.
- Old and new answers compared over generated nonvolatile OFFSET calls (written, INDEX, union, other-sheet and
  missing-sheet bases; moves and sizes; readers and range ends): no difference.
- Chains of OFFSET-over-INDEX cells against main, with and without `--jitless`.
