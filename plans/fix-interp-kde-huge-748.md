# Fix: FREQUENCY, KDE, INTERP2 and SMOOTHSPLINE on a reference too large to lay out (part of #748)

## Problem

`FREQUENCY` (data and bins), weighted `KDE`'s sample and weights (unweighted KDE already skipped the blanks), and `INTERP2`'s and `SMOOTHSPLINE`'s points laid every
reference out, so a huge, mostly blank one such as `S!A1:XFD262144` answered #ERROR!.

## Scope

`INTERP`, `SPLINE` and `KDE`'s x take one value each and answer an array element by element; their time-outs belong
to the one-value slots of #736 and are left out. `INTERP2`'s grid and `SMOOTHSPLINE`'s known points already answer such
a reference: the axes and known points answer #VALUE! (not a line), the grid matrix its first error, else #VALUE!
(a matrix holding a blank is not a matrix).

## Approach

- `FREQUENCY` (`frequencyCells`, matrix.ts): a stored reference stands for its stored cells, plus one blank for the
  places it leaves out, so bins holding only errors among blank places are not read as bins of errors alone.
- `KDE` (`weightedSample`): each side is laid out or stored (`PairSide`); errors values before weights, then #VALUE!
  for sides of different sizes, then the pairs at the values' kept places (`keptPairs`), since only a value holding a
  number keeps its pair.
- `INTERP2` and `SMOOTHSPLINE` (`pointsArg`, grid-interpolation.ts): points too large to lay out are kept as their
  stored cells. They answer one cell each, so their answer could not be laid out either: #NUM!, the cap's answer, after
  every other check (INTERP2's pairing #N/A, the grid, method and flag; SMOOTHSPLINE's fit). A single cell pairs with
  them; otherwise only stored points of the same rows and columns do.

## Tests

`tests/engine/test_interpolationOversized.ts`: an empty huge reference; KDE's #VALUE! for weights of another size;
#NUM! for points after every other check; generated stored cells against the same cells laid out for FREQUENCY and
KDE; the first error cell, values before weights; stored bins of errors among blank places.
`tests/engine/oversizedEquivalence.ts` holds the generated sheets and the comparison the oversized suites share.
