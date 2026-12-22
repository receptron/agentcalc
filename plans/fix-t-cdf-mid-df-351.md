# fix: the t CDF above ½ from ν = 0.03 up, summed as pairs (#351)

## Problem

P(T ≤ x) for x > 0 at ν from `CENTRAL_MASS_DF_BELOW` up to `LARGE_DF` is 1 − P(T > x). The tail's incomplete
beta carries its own error into the answer: ln B(ν/2, ½) from three log-gammas that cancel (several eps absolute at
a small ν/2), and the continued fraction's rounding near the turning point at a large ν. Both forms of the CDF read
the same incomplete beta there, so no choice between them helps.

## Approach

A new pure module, `student-cdf-pair-math.ts`, takes the CDF in double-double and rounds once:

- x = r/(1 + r), y = 1 − x, r = x²/ν, read from `preciseLogSquareRatio` and ln(1 + r) as pairs.
- Two series of positive terms, I_z(p, q) = z^p (1 − z)^q / (p B(p, q)) · Σ (p + q)ₙ/(p + 1)ₙ zⁿ: the tail ½·I_y(ν/2, ½)
  and the mass ½·I_x(½, ν/2). The one in the smaller variable is summed: both share p + q, and the terms rise while
  n(1 − z) < (p + q)z − (p + 1), then fall like zⁿ.
- ln B(a, ½) = ½ ln π − (ln Γ(a + ½) − ln Γ(a)); the difference from its asymptotic series in 1/z (coefficients
  (2^(1−2k) − 2) B₂ₖ / (2k(2k − 1))) after moving a up to `ASYMPTOTIC_FROM` by Γ(z + 1) = z Γ(z), the products as pairs.
- Where (ν/2)·ln(1 + r) passes −`NEGLIGIBLE_LOG` the tail is far below the last digit of 1, and the answer is 1.

`studentUpperTail` takes it for t < 0 (the CDF at −t) at ν from the bound up to `LARGE_DF`. The upper tail at t > 0,
the two-tailed tail and the quantile are unchanged. The series costs many times the incomplete beta, so the conditional
CDFs inside MVT.DIST's lattice and the bivariate t's quadrature take `studentCdfFromBeta`, main's arithmetic; their
outer bounds and every scalar CDF take the series.

## Tests

- `tests/tools/generate_student_cdf_pair_reference.py` (mpmath): #351's examples, the bound, the largest
  double, a ν just below `LARGE_DF`, generated (x, ν); and ln Γ(a + ½) − ln Γ(a) split.
- `tests/engine/test_studentCdfPair.ts`: within a unit of mpmath; DIST's CDF and SF at −x on the examples; no step
  down across x and neighbouring doubles at several ν; the route by ν; scale; NaN and infinite inputs; the half rise.
