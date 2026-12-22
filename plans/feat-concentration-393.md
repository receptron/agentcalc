# feat: GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS, RLE (#393)

## Goal

Concentration, inequality, ABC classes and run lengths.

## Design

- `concentration-math.ts`: pure rules. Gini as the weighted mean difference (the reference writes out reldist's sum over the Lorenz curve's steps; equal weights give ineq's Gini); Lorenz as ineq's Lc; HHI as the sum of squared shares as given; Theil T with a zero adding its limit 0, agreeing with PySAL at ordinary scales while its shares stay positive and its total finite (PySAL puts the smallest normal double, over the total, in place of a zero; ineq drops zeros from the mean) and L as the mean log deviation; ABC by cumulative share up to and including the value; RLE compared as UNIQUE compares cells.
- Values are multiplied by a power of two that brings the largest near 1 (exact unless a value falls below the normal doubles) and summed with Neumaier's carried rounding, so huge or tiny values keep their answers and decimal ties stay ties; weighted products are formed from factors scaled apart, and running weight sums each keep their own power of two. Gini is the weighted mean difference: adjacent gaps times the weight below and above, the terms summed in one frame and scaled once, never negative and at most 1; a running sum and its carry are halved together where their total would overflow. Theil terms are taken about the mean ((1 + d)·ln(1 + d) − d, d − ln(1 + d)), never negative, by series for small d and through x/μ far from it; offsets are taken from the first value when every value is within a factor of two of it. L with a zero is #NUM!, after all-zero values give #DIV/0!. Theil's L goes through logarithms where a framed value underflows. ABC cut ties use MEDIAN.WEIGHTED's boundary tolerance.
- A reference the sheet keeps as stored cells is read sparse: RLE counts each consecutive gap of blank places as one run, a one-row or one-column series with a blank place answers its first error or #VALUE! without being laid out, other shapes are #VALUE!, more than 25 cuts answer its first error or #NUM!.
- `concentration.ts`: series read as the time series functions read them; arguments read in order before the domain checks.

## Verification

- `tests/tools/generate_concentration_reference.py` (PySAL inequality 1.2.0, pandas 3.1.2, the R formulas written out) → `test_concentrationReference.ts`.
- `test_concentration.ts`: extremes, weights as repetition, refusals, scale, argument order, RLE case.
