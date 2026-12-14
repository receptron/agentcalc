# fix: studentQuantile near p = ½ (#133)

## Problem

`studentUpperQuantileHalf` runs safeguarded Newton steps on ln P(T > t) = ln q. Near ½ the tail P(T > t) is close
to ½ and holds only absolute precision, so the step stops once the tail rounds to q. The answer t is small there,
so it keeps the starting point's error as a relative error. Reproduced against mpmath 1.3.0 for every ν tried,
fractional and above the large-ν switch included: one ulp from ½ the answer is half the true t, and the loss
shrinks as p moves away. T.INV, T.INV.2T and every caller of `studentQuantile` / `studentUpperQuantile` inherit it.

## Fix

- `student-central-mass-math.ts` (pure): `studentCentralMass(t, ν)` = P(0 < T < t) = ½ − P(T > t).
  - Below the large-ν switch it is ½·I_x(½, ν/2) with x = t²/(ν + t²), taken through ln(t²/ν) as the tail is, so
    neither t² nor x underflows.
  - From the switch up it is the same Abramowitz & Stegun transform the tail uses there, as ½·erf(w/√2), so a tiny
    t is not lost to w².
  - `LARGE_DF` moves here with it; `distribution-math.ts` imports it.
- `distribution-math.ts`: the Newton step now solves an equation, measure(t) = target. For q from ¼ up
  (`isCentralProbability`, shared with the normal quantile) it is the mass = ½ − q, which is exact there and goes to 0
  with t; below ¼ it is the tail = q, as before. The doubling that finds the upper end of the bracket compares the
  same measure: for a ν far below 1 the tail at t = 1 rounds across q and would cut the root off. Start and stopping
  rule are unchanged.
- `logsOfRatioShare` moves unchanged into `ratio-share-math.ts`, so the mass can use it without a cycle through
  `distribution-math.ts`; `noncentral-t-math.ts` imports it from there.

## Scope

- In scope: the t quantile and every caller.
- Unchanged: q below ¼, where the tail keeps relative digits. Checked by running main's `distribution-math.ts`
  beside the new one over generated q outside the middle and ν from fractional to above the switch, comparing whole
  results (`Object.is`): no difference.
- Not taken: accepting a Newton step of zero once t has become a bracket end. It moved the tail-route answers at the
  last digits in both directions against mpmath, and in the middle it did not lower the worst error, which comes from
  the mass itself.
- Out of scope: the remaining few tens of ulps in the middle from ν near 0.1 up. The incomplete beta forms the mass
  as e^(½ ln x + …), and for t near 1e-16 ln x is far below 0, so its rounding becomes a relative error.
- Out of scope: a fractional ν well below 1. There the incomplete beta at the small shape ν/2 cancels for the tail and
  the mass alike, so main and this change are both accurate only to a few parts in 1e13 down to 1e10 (#152).
- Out of scope: a root above 2^1023, which only a ν far below 1 reaches. The bracket's doubling stops there, as on
  main (#151).
- Out of scope: the mass at a t far below the quantile's reach. It goes to 0 a subnormal step early, and at t near
  the largest double the large-ν route meets `erf` returning NaN for some x above half the largest double (#150).
- Out of scope: other quantiles with a median of 0. Cauchy, Laplace and logistic are closed forms; the normal is #127.

## Tests

- `tests/tools/generate_student_quantile_reference.py` (mpmath 1.3.0, seed 133): the quantile as the root of the
  mass t·Γ((ν+1)/2)/(√(νπ)Γ(ν/2))·2F1(½, (ν+1)/2; 3/2; −t²/ν) at 400 bits, for the double p the engine reads, at p
  drawn near ½ on both sides, the neighbours of ½, ¼ and ¾, and ν from fractional to above the switch; the mass at
  fixed t down to 1e-300; T.INV and T.INV.2T cases.
- `tests/engine/test_studentCentralQuantile.ts`:
  - the fixture through `studentQuantile`, T.INV and T.INV.2T (p from a cell: a formula literal keeps fifteen
    digits), and through `studentCentralMass`; the issue's example;
  - the mass at 0, infinity, NaN, a t whose square underflows under either ν route, the normal limit at ν = 1e300,
    and rising in t;
  - 0, not −0, at ½; the root kept inside the bracket for ν far below 1; agreement across ¼ and ¾;
  - generated p (seed printed; `STUDENT_QUANTILE_SEED`): the series (d/f₀)(1 + (ν+1)/(6ν)(d/f₀)²) in d = p − ½;
    the mass at the answer giving back ½ − p; the exact mirror across ½ and order through the middle.
