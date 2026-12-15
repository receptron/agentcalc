# Fix: TAYLOR's power recurrence underflowing near the smallest doubles (#167)

## Problem

`powerFromNonzero` forms p_k = Σ ((r+1)·j − k)·a_j·p_{k−j} / (k·a_0). For a start near the smallest normal double,
a product of nonzero factors can round below the normal numbers, to a subnormal or to 0, while p_k itself is a
normal number. `(2.839117556524439e-306 + 1.2689682622849847e-305·x)^0.5` answers p_1 = 0 where it is
3.765555707582585e-153. #145's scaled route, which carries a mantissa and an exponent apart, was taken only where
a step overflows.

## Fix

The scaled route is also taken where a step's underflow costs more than its sum's rounding.

- `underflowLoss` measures what a plain step lost to products of nonzero factors rounded below the normal
  numbers: for each term whose w·a_j or (w·a_j)·p_{k−j} landed there, its exact distance from w·a_j·p_{k−j},
  kept as exact pieces so the loss itself cannot underflow or round.
- A step whose loss is no more than its sum's rounding (ε·|sum|), decided by the sign of their exact difference rounded once, still counts as
  precise, so a product that lands exactly on a subnormal, or loses less than that, leaves the answer bit for bit
  as it was. A sum of 0 counts as precise only where nothing was lost: a cancellation that is exact stays 0, and
  one that happened only because the products were rounded is recovered.
- Inside the scaled route, a step whose plain products do not all keep their precision is taken in scaled
  arithmetic instead of making the route give up. Every later step is scaled, the error bound and the
  normal-results check are unchanged, and where they cannot vouch for a coefficient the plain answer stands.

## Verification

- `tests/engine/test_taylorPowerOverflow.ts` pins, failing on `main`: the issue's coefficient; generated
  (A + B·x)^r near the smallest normal double against the closed form; the two squares
  (1E-150+1E-150x+1E308x²+1E308x³)² and (1E-150+1.2345E-20x²+1E308x³)², and (1E200+5E-324x+1E150x²)^1.5, which
  were `#NUM!` (pinned so by #145's tests) and now give the recurrence's values; a loss too small for a double; a
  first product's loss carried by p_(k−j); a sum that cancels only after rounding.
- It also pins, passing on `main` as well: products that underflow without losing more than the sum's rounding
  keep the plain answer bit for bit, and an exact cancellation stays 0.
- Old and new `powerSeries` were run side by side on generated series (`diff145.ts` from #145) and every changed
  coefficient was scored against the recurrence in mpmath at 80 digits.
