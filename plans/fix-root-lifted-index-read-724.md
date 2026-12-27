# fix: a lifted INDEX that draws is left for its scoped read at the formula root (#724)

## Finding

The evaluator resolves reference calls at the formula root (`resolveReferenceCalls`, referenceCalls.ts) before any
reader or the function's own handler opens a read-ahead scope (readAheadValues.ts). Two of those resolutions read an
INDEX taken element by element over a union (`liftedIndexCall`) whose area draws without a choice:

- `trimRangeReference`, for TRIMRANGE's range: `=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(2*RAND()))))` drew
  three times on main, the answer from a later draw.
- `resolveIndexRanges`, for an INDEX standing as a range end: `=SUM(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*3)))`
  answered `#REF!` from its second draw where its first picks the area that answers `#VALUE!`.

The draw taken there is kept nowhere, so the scoped read draws again. The same area written as a choice
(`IF(RAND()<0.5,1,2)`) is already held from the root by `heldForItsPiece` / `namesChoice`.

## Change

One rule for both places, `leftForItsScope` (referenceCalls.ts): outside a reader's scope (`readsInScope`, new in
readAheadValues.ts), a lifted INDEX whose text does not answer alike (`answersAlikeAhead`) is left unresolved for the
scoped read that keeps its draw. A call that answers alike is resolved as before, so no non-drawing answer moves.

## Left out

- A plain INDEX (scalar positions) under TRIMRANGE whose area draws, and ROWS / ISREF / SINGLE of a range ending at a
  lifted INDEX, still draw more than once on main and here, through other paths (the plain INDEX is not lifted; the
  reference readers read the range end twice inside their own scope): #803.

## Verification

- A throwaway harness ran TRIMRANGE (with and without its modes) and range ends at a lifted or plain INDEX over a union,
  its area drawn by arithmetic, ROUND or a choice, under SUM, COUNTA, ROWS, SINGLE, ISREF, LET and AGGREGATE, with RAND
  scripted, on origin/main and this branch. Every changed row draws fewer times than on main, and no formula without a
  draw changed.
- `tests/engine/test_rootLiftedIndexDraw.ts`: draw counts and first-draw answers for the issue's rows; red on main.
