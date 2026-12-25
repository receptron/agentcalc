# fix: an aggregate over XLOOKUP searches a wrapped lookup array as its reference (part of #592)

## Problem

An aggregate reading XLOOKUP whole (`SUM(XLOOKUP(…))`) asks XLOOKUP's picker (`xlookupChosenArgument`) for the cell it
finds. The picker searched the lookup array as written. A choice or brackets around a reference (`IF(TRUE,D1)`,
`(D1)`, `CHOOSE(1,D1)`) read through the range reader drop an error cell, so an approximate search over `D1` holding
`#N/A` found nothing and answered if_not_found, where the call alone, which reads the reference, finds the error cell
as the next larger value. The cross-sheet split the issue first listed (`#REF!` under SUM) no longer reproduces on main.

## Change

`literalChoice.ts` `literallyChosenReference` reads, from the lookup array's text alone, the one reference it names
through what needs no calculation to decide: brackets, IF whose condition is TRUE, FALSE or an unsigned finite number
(read by the engine's own truth test, so a subnormal is FALSE), and CHOOSE whose index is digits naming a choice, each
call taking its registered argument count. It ends only at one reference on one sheet and on Excel's grid. The text is
the formula as the engine reads it: number literals are normalized (a long one is written with an exponent) and
intersections resolved before the picker sees it, so those normalized forms count as literals too.
`xlookup.ts` `searchedLookupArray` searches that reference in place of the wrapper. Anything else, and a lookup array
writing a missing sheet, another workbook (`[1]S!A1`) or an error value anywhere (an unused branch on a missing sheet is still read by the call
alone, and a 3-D span over one reaches the picker as `#REF!`), is searched as written, as on main. The picker
calculates nothing it did not calculate before.

Earlier rounds decided any choice ahead by evaluating it; each fix opened a new split (a missing sheet, the reference
readers, a side effect decided twice). The rule is now stated as what is PERMITTED, and it deliberately leaves some
safe wrappers as before.

## Left out (on #592)

- A choice decided by a calculation (`IF(A1=1,D1)`), `IFERROR(1/0,D1)`, `LET(q,D1,q)`, `IFS`, `SWITCH` and INDIRECT are
  searched as written, as before.
- A lookup array naming a missing sheet through a call (`IF(TRUE,INDEX(Missing!A1,1))`,
  `IF(TRUE,INDIRECT("Missing!A1"))`) still answers if_not_found under an aggregate and #REF! alone.
- A catcher around one blank cell: #667. A return array on a missing sheet: #673.

## Verification

- `tests/engine/test_literalChoice.ts`: the forms named and the forms refused (signed, percent, non-finite, text and
  out-of-range literals, empty and surplus arguments, CHOOSE past its registered count, spills, off-grid cells, unions).
- `tests/engine/test_xlookupPickedLookupArray.ts`: a grid of lookup values, literal wrappers (same sheet and qualified,
  a range and one error cell) and modes, each alone against under SUM; reference readers beside an unused missing
  branch; SPARKLINE counts.
- Differential run against main over the permitted and refused wrappers, seven readers and a SPARKLINE count grid:
  every difference is a permitted wrapper now answering what the bare reference answers, or fewer SPARKLINE calls
  where a literal condition leaves a branch unread.
