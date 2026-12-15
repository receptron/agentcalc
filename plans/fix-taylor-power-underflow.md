# Fix: TAYLOR's power recurrence underflowing near the smallest doubles (#167)

## Problem

`powerFromNonzero` forms p_k = Σ ((r+1)·j − k)·a_j·p_{k−j} / (k·a_0). For a start near the smallest normal double,
a product of nonzero factors can round below the normal numbers, to a subnormal or to 0, while p_k itself is a
normal number. `(2.839117556524439e-306 + 1.2689682622849847e-305·x)^0.5` answers p_1 = 0 where it is
3.765555707582585e-153. #145's scaled route, which carries a mantissa and an exponent apart, was taken only where
a step overflows.

## Fix

The scaled route is also taken where a step's underflow costs more than its sum's rounding.

- `underflowLoss` bounds what a plain step lost to products of nonzero factors rounded below the normal numbers:
  the smallest subnormal for each such product, and for a weighted term w·a_j that underflowed, that times
  p_{k−j}, which it is multiplied by next.
- A step whose loss is within its sum's rounding (`ROUNDING · |sum|`) still counts as precise, so an underflowed
  product too small to matter leaves the answer bit for bit as it was. A sum that cancels to 0 loses nothing to
  underflow and is not affected.
- Inside the scaled route, a step whose plain products do not all keep their precision is taken in scaled
  arithmetic instead of making the route give up. Every later step is scaled, the error bound and the
  normal-results check are unchanged, and where they cannot vouch for a coefficient the plain answer stands.

## Verification

- `tests/engine/test_taylorPowerOverflow.ts`: the issue's coefficient; generated (A + B·x)^r near the smallest
  normal double against the closed form; two TAYLOR formulas that were `#NUM!` and now give correctly rounded
  coefficients (one of them was pinned as `#NUM!` by #145's tests); a harmless underflow that keeps the plain
  rounding. All fail on `main`, and the last also fails when the loss check is replaced by "no underflow at all".
- Old and new `powerSeries` were run side by side on generated series (`diff145.ts` from #145) and every changed
  coefficient was scored against the recurrence in mpmath at 80 digits.
