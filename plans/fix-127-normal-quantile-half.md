# fix: normalQuantile near p = ½ (#127)

## Problem

`normalQuantile` refines Acklam's start with Halley steps on Φ(z) − p. Near ½, Φ(z) is close to ½ and holds only
absolute precision, so the step stops once Φ(z) rounds to p. The answer z is small there, so it keeps the starting
point's error as a relative error. NORM.S.INV, NORM.INV, `normalQuantileOfLog` and every other caller inherit it.

## Fix

- `central-normal-quantile-math.ts` (pure): for ¼ ≤ p ≤ ¾, z = √2·erfinv(2p − 1).
  - 2p − 1 is exact from ¼ up.
  - `erfinv`'s central branch runs Newton on erf, which keeps relative digits near zero.
- `normalQuantile` takes that branch after its mirror across ½.
  - The upper half still mirrors to 1 − p, which is exact.
  - p outside ¼–¾ is untouched.
- `normalQuantileOfLog` (scipy's ndtri_exp) handed the middle to `normalQuantile(e^y)`, so it inherited the loss and also lost digits rounding e^y near ½. For ln ¼ ≤ y ≤ ln ¾ it now answers √2·erfinv(expm1(y + ln 2)), with ln 2 split into `Math.LN2` and its low part so that e^y − ½ keeps its digits.

## Scope

- In scope: the normal quantile.
- Out of scope: the t quantile. It has the same cause, Newton on a tail near ½. Its fix is a different identity, so it is filed as #133.
- Out of scope: the subnormal end of `normalQuantile`, which is #125.

## Tests

- `tests/tools/generate_distribution_reference.py` adds `centralNormalQuantile`, √2·erfinv(2p − 1) at 50 digits taken at the double p the engine reads (near ½ the decimal and the double differ in the answer's leading digits), and `centralNormalQuantileOfLog`, the exact inverse at the double ln p. They are matched through `normalQuantile` and NORM.S.INV, and through `normalQuantileOfLog`, at a few ulps.
- Over generated p near ½ (seed printed; `CENTRAL_QUANTILE_SEED`):
  - the series √(2π)·d·(1 + πd²/3 + 7π²d⁴/30) in d = p − ½;
  - monotonicity inside the middle;
  - the exact mirror across ½.
- Edges:
  - +0 at ½;
  - NaN in, NaN out;
  - the range test at ¼ and ¾ and their neighbours;
  - agreement to a few ulps across each switch.
- Behaviour outside ¼–¾ is the same: checked by running the old and new functions side by side over generated p.
