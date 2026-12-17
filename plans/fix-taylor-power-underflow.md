# Fix: TAYLOR's power recurrence underflowing near the smallest doubles (#167)

## Problem

`powerFromNonzero` forms p_k = Σ ((r+1)·j − k)·a_j·p_{k−j} / (k·a_0). For a start near the smallest normal double,
a product of nonzero factors can round below the normal numbers, to a subnormal or to 0, while p_k itself is a
normal number. `(2.839117556524439e-306 + 1.2689682622849847e-305·x)^0.5` answers p_1 = 0 where it is
3.765555707582585e-153. #145's scaled route, which carries a mantissa and an exponent apart, was taken only where
a step overflows.

## Fix

The scaled route is also taken where a step loses bits below the normal numbers.

- The rule is a permit: a plain step keeps its answer only if every product of nonzero factors that lands below
  the normal numbers, w·a_j or (w·a_j)·p_{k−j}, is exact there (`lostBitsBelowNormal`, checked against the exact
  product's pieces). Any loss, however small, takes the scaled route. An earlier version compared an estimate of
  the loss with the sum's rounding; reviews found a new gap in each estimate, so the rule was inverted.
- The permit rejects some safe steps: a loss too small to change the plain answer still sends the whole series to
  the scaled route. That route takes a step plainly only where every product is normal or 0, so its scaled steps
  can start before the first loss (at an exact subnormal product), and its coefficients are within its error bound
  but can be a few units in the last place from the plain ones. A test states this.
- Tininess is judged after rounding: a product that rounds up to the smallest normal is off by at most the
  rounding unit, as any normal product is, so it is not a loss below the normal numbers.
- A sum that cancels exactly keeps its 0. A cancellation caused only by rounded products is recovered where the
  scaled route vouches for the whole series; where it cannot, every coefficient is the plain recurrence's, as
  before.
- Inside the scaled route, a step whose plain products do not all keep their precision is taken in scaled
  arithmetic instead of making the route give up. Every later step is scaled, the error bound and the
  normal-results check are unchanged, and where they cannot vouch for a coefficient the plain answer stands.

## Verification

- `tests/engine/test_taylorPowerOverflow.ts` pins, failing on `main`: the issue's coefficient; generated
  (A + B·x)^r near the smallest normal double, whose every coefficient is 0 or normal, against the closed form;
  the two squares (1E-150+1E-150x+1E308x²+1E308x³)² and (1E-150+1.2345E-20x²+1E308x³)², and
  (1E200+5E-324x+1E150x²)^1.5, which were `#NUM!` (pinned so by #145's tests) and now give the recurrence's values;
  losses of a single bit or less, including one a double cannot hold.
- It also pins, passing on `main` as well: steps whose underflowing products are exact keep the plain answer bit
  for bit, an exact cancellation stays 0, and a series the scaled route cannot vouch for stays whole.
- Old and new `powerSeries` were run side by side on generated series (`diff145.ts` from #145) and every changed
  coefficient was scored against the recurrence in mpmath at 80 digits.
