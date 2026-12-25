# test: the power-transform peak check allows the likelihood's own rounding (#717)

## Finding

`POWER_TRANSFORMS_SEED=403020` draws four values near 1e-4 of both signs. Yeo-Johnson's transform of values that
small is all but linear in lambda, so the log-likelihood is nearly flat: its curvature at the peak is a tiny fraction
of the likelihood's size. The fitted lambda agrees with the exact maximum (mpmath at 60 digits, the slope's root) to
within rounding. Exactly, the likelihood a step either side of it is lower than at the peak, by far less than one ulp
of the likelihood. The double-precision likelihood rounds that difference away, so one side came out one ulp
higher and the strict `>=` failed. The fitter is right; the check asked the likelihood for digits it does not carry.

## Fix

- The peak check allows a few ulps of the likelihood's two parts (|llf| and |λ − 1|·Σ|log|). The margin is measured
  over generated samples, not a derived bound on the likelihood's rounding. A lambda shifted by more than half the step
  still fails the suite: the generated samples whose likelihood is not that flat see the drop, and the reference case
  checks the fit itself.
- The issue's sample joins the fixed cases of `generate_power_transforms_reference.py`, so the fitter's lambda on it is
  compared with mpmath's exact maximum. The fixture was regenerated with Python 3.14, which reproduces every existing
  case byte for byte (earlier Pythons draw the random cases a last digit apart).

## Checked

- Box-Cox and Yeo-Johnson over many generated samples in the test's shape and over tiny-scale samples of three or more
  values: every strict-check failure sits within the allowance, and each one sampled has a lambda matching mpmath's
  maximum to within rounding.
- Shifting the fitted Yeo-Johnson lambda by more than half the step fails the suite. A sample as flat as the issue's
  can pass the peak check either way; the reference case catches the shift there.
