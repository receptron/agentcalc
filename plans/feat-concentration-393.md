# feat: GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS, RLE (#393)

## Goal

Concentration, inequality, ABC classes and run lengths.

## Design

- `concentration-math.ts`: pure rules. Gini as reldist's sum over the Lorenz curve's steps (equal weights give ineq's Gini); Lorenz as ineq's Lc; HHI as the sum of squared shares as given; Theil T as PySAL (a zero adds nothing; ineq drops zeros from the mean) and L as the mean log deviation; ABC by cumulative share up to and including the value; RLE compared as UNIQUE compares cells.
- Values are multiplied by a power of two near the largest (exact) and summed with Neumaier's carried rounding, so huge or tiny values keep their answers and decimal ties stay ties; weighted products are formed from factors scaled apart. Theil's L goes through logarithms where a framed value underflows. ABC cut ties use MEDIAN.WEIGHTED's boundary tolerance.
- A reference too large to lay out is read sparse: RLE counts the blank places as one run, series readers refuse its shape, cuts answer its first error or #NUM!.
- `concentration.ts`: series read as the time series functions read them; arguments read in order before the domain checks.

## Verification

- `tests/tools/generate_concentration_reference.py` (PySAL inequality 1.2.0, pandas 3.1.2, the R formulas written out) → `test_concentrationReference.ts`.
- `test_concentration.ts`: extremes, weights as repetition, refusals, scale, argument order, RLE case.
