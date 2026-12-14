# fix: the ICC shift-invariance property allows for a coefficient's own conditioning (#98)

## Observed

`RELIABILITY_SEED=396401` fails "Cronbach's alpha and every ICC do not change when the whole table is shifted…" in
`tests/engine/test_reliability.ts`: ICC2k before and after adding 7 to every rating differ by more than
`SHIFT_TOLERANCE` (1e-9).

## Cause: a test defect, not a code one

The failing table (5 subjects, 4 raters) has MSB = 0.2855, MSJ = 1.4845, MSE = 2.9062, so ICC(A,k)'s denominator
MSB + (MSJ − MSE)/n is 0.0012, a thousandth of its terms. ICC2k there is −2246.29, and the shifted table's mean
squares agree with the table's to about 1e-15 of themselves (the shift only changes the rounding of the sums), which
that cancellation amplifies to 1.3e-9 in ICC2k: 6e-13 of its size. Both answers are as accurate as the inputs allow;
the property's fixed absolute tolerance is what fails. `meanSquares` already works from deviations about the means.

## Fix

The property compares each ICC within the larger of SHIFT_TOLERANCE and the coefficient's reach under rounding:
how far it moves when each mean square moves by 1e-13 of itself (`iccRoundingReach`, from `iccCoefficients`
itself, so the test repeats no formula). A well-conditioned coefficient keeps the 1e-9 tolerance; one whose
denominator nearly cancels gets the room its conditioning needs. The seed already prints, in a console line and the
suite's title, with the variable to rerun it.
