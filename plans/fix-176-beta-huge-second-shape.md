# fix: the incomplete beta with a second shape near the largest double (#176)

## Problem

`=BETA.DIST(1E-307,1,1E308,TRUE)` was `#NUM!`; the answer is 1 − (1 − x)^b = 1 − e^(−10). Two things broke:

- The continued fraction's coefficients are ratios of products of shapes, −(a + m)(a + b + m) x / ((a + 2m)(a + 2m + 1))
  and m(b − m) x / ((a + 2m − 1)(a + 2m)). With a shape near the largest double the products overflow, and the
  coefficient is Infinity / Infinity, NaN. Below the turning point that is the second shape in (a + m)(a + b + m);
  past it the fraction runs with the huge shape first and both products overflow.
- Past the turning point, with the huge shape p first and q the other, the even coefficients are of order 1 / p²,
  below the smallest double, yet they count: each meets the product of two odd levels 1 + d_odd of order 1 / p.
  Lentz's guard also moved the first level, about x itself, up to its own floor.

## Approach

- `src/engine/functions/beta-fraction-coefficients-math.ts`, pure: `evenCoefficient` and `oddCoefficient` take main's
  product form, operation for operation, where neither product overflows; otherwise a product of ratios near 1.
  Main's loop takes its coefficients from them, through `coefficientsFor`: with x past the fraction's own turning
  point it takes the plain products instead, so an overflow there stays non-finite as on main. Only a caller whose x
  rounded to 1 asks for the fraction there (#193), and the overflow-safe form then gave answers outside [0, 1] where
  main had `#NUM!` (review round 3, `=BINOM.DIST(0,1E308,4E-307,TRUE)`).
- `src/engine/functions/beta-fraction-huge-shape-math.ts`, pure: `betaFractionHugeFirstShape` evaluates the fraction's
  even contraction, 1 / (L₀ − n₁ / (L₁ − n₂ / …)) with L_k = 1 + d_(2k) + d_(2k+1) and n_k = d_(2k−1) d_(2k), every
  level scaled by p: levels p L_k and numerators p² n_k are of order 1, and the fraction is p / (p L₀ − …). The levels
  are formed from 1 − x, regrouped as in the near-one fraction.
- `betaContinuedFraction` takes that route for a first shape of at least `HUGE_FIRST_SHAPE` with x above ½, where 1 − x
  is the exact one of the two. With x at or below ½ the regrouped first level, (p + q)(1 − x) + 1 − q, cancels when q
  is huge too, and main's form is kept. The route takes shapes strictly above `HUGE_FIRST_SHAPE`, the square root of
  the largest double, whose own square is still finite; the next shape up is where main's products first overflow.
  Earlier versions started lower, or included the root itself, and moved finite answers by an ulp (review rounds 1
  and 2, `=BETA.DIST(2.0861E-150,1,1E150,TRUE)` and `=BETA.DIST(1.51203E-154,1,2^512*(1-2^(-53)),TRUE)`, both now
  pinned exactly).

## Verification

- A fixture from a committed generator, `tests/tools/generate_beta_huge_shape_reference.py`: a positive series at
  high precision with ln B at enough digits, since mpmath's `betainc` keeps no digits of ln B at these shapes. Second
  shapes up to the largest double, first shapes ½ to 7.5, b x from 2 to 40 on both sides of the turning point.
- Closed forms I_x(1, b) and I_x(2, b) at generated huge b; the fraction alone against its closed forms at q = 1, 2.
- The issue's sheet examples; a both-huge case below the turning point that stays +0.
- Pure-function tests in both directions: main's products where finite (at inputs where the two orders round
  differently), ratios where they overflow, NaN.
- Differential against main over generated shapes: answers change only where main was non-finite, and every changed
  answer the series can score agrees with it within the front's own rounding.
- A sweep where x rounds to 1 (a huge, b small, a (1 − x) moderate): no answer leaves [0, 1] that main kept inside,
  and the answers that were `#NUM!` agree with the Poisson limit Q(b, a (1 − x)).
- Mutants caught: the turning-point selection off (overflow-safe everywhere, or products everywhere), the route off, the x > ½ condition dropped, the threshold lowered, either coefficient taken by the
  ratio order where the product is finite, either coefficient's fallback removed, the contracted
  numerators zeroed.

## Scope

- With the huge shape first and 1 − x below half an ulp of 1, x rounds to 1 and the side is chosen wrongly (#193).
  Main does the same, down to moderate shapes; left to that issue. This change keeps `#NUM!` where main had it there,
  and answers where x rounds to 1 but the fraction is still before its turning point.
- The upper side's 1 − front · F / b still cancels for small answers, as on main.
