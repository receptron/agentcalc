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

`leftForItsScope` (referenceCalls.ts), read at both places, states what is permitted: outside any reader's scope
(`readsInScope`, new in readAheadValues.ts), a lifted INDEX whose text does not answer alike (`answersAlikeAhead`) is left
unresolved for the scoped read that keeps its draw only when the cell's own formula (`ownFormula`) passes `keepsItsDraw`:
TRIMRANGE of the call with at most its two modes, each a whole number or left out, or a sheet range (`isSoleRangeReference`)
ending at the call, alone or the one argument of SUM, COUNTA or SINGLE, its row and column numbers or array constants, and
its area drawn by RAND through INT, ROUND and arithmetic on whole numbers with no sign operator (`isPlainLiftedIndex`),
the INDEX and TRIMRANGE written with no space before their brackets. Every other formula reads it at the root as before. Reviews found an enumeration of bad contexts kept
growing (OFFSET bases and arguments, criteria readers, a later or earlier draw in the formula, range operators, positions
that read again), so the rule lists the forms it serves and rejects the rest, some safe ones included.

## Left out

- A plain INDEX (scalar positions) under TRIMRANGE whose area draws, and ROWS / ISREF / SINGLE of a range ending at a
  lifted INDEX, still draw more than once on main and here, through other paths (the plain INDEX is not lifted; the
  reference readers read the range end twice inside their own scope): #803. So is a read inside another reader's scope
  and every formula outside the permitted forms, read as on main.

## Verification

- A throwaway harness ran TRIMRANGE (with and without its modes) and range ends at a lifted or plain INDEX over a union,
  its area drawn by arithmetic, ROUND or a choice or undrawn (NOFUNC, TODAY, NOW, constants), under SUM, COUNTA, ROWS,
  SINGLE, ISREF, LET, AGGREGATE, OFFSET, IFERROR, SUMIF, COUNTIF, ANCHORARRAY and beside other draws, with RAND scripted
  four ways, on origin/main and this branch. Every changed row has a draw, draws fewer times than on main and has a
  permitted form.
- `tests/engine/test_rootLiftedIndexDraw.ts`: draw counts and first-draw answers for the issue's rows; red on main.
