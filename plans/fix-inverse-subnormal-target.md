# fix: inverse distributions at a subnormal target probability (#183)

## Problem

Every inverse distribution compares its target probability with a tail (the cumulative or the upper tail) computed
as a double. Below the smallest normal double the doubles' grid is coarse, so a tail within half a unit of a
subnormal target rounds onto it, and the comparison is decided by that rounding rather than by the exact tail.
`=BINOM.INV(64,0.9999912157575701,5E-324)` answered 0 (the exact chance of no successes is about half a unit, below
the target, so the answer is 1); `=BETA.INV(5E-324,1,5E-324)` answered where the cumulative first rounds up to the
target, about where it is half the target. The same held for every inverse that searches a tail: `BETA.INV`,
`BINOM.INV`, `GAMMA.INV`, `CHISQ.INV`, `CHISQ.INV.RT`, `F.INV`, `F.INV.RT`, `T.INV`, `T.INV.2T`, and their callers
(`DIST`'s `"ppf"`, the proportion intervals, the conjugate posteriors). `T.INV.2T` also halved the target before the
search, which rounds a subnormal target's last bit away (to 0 for the smallest double, `#NUM!`).

## Fix

One rule, in `src/engine/functions/subnormal-target-math.ts`:

- `targetScale(target)`: a power of 2 above 1 for a subnormal target, else 1. An inverse multiplies its target by it
  and asks the tail for the same multiple, so both are compared where the doubles keep their precision. A normal
  target's scale is 1, which every tail treats as before.
- `scaledExp(logValue, scale)`: scale · e^logValue, formed from ln of the scaled value through fdlibm's split ln 2
  where e^logValue is subnormal and the scale above 1, so it is rounded once in the normal range; otherwise the
  exponential times the scale, exactly as before.

The searches take the scale from the target: `invertIncreasing` / `invertDecreasing` (beta, gamma, chi-square, F),
`binomialQuantile`, and the t quantile's equation, which also seeds its start from the smallest double where a halved
target rounds to 0. `studentTwoTailQuantile` halves the target after scaling it.

Each tail takes the scale as an optional last argument (default 1) and applies it before its last rounding on every
route whose answer can be subnormal:

- incomplete beta (`regularizedBetaFromLogs`, which already took ½ or 1 for the t tail): the continued fraction's
  lower answer (`lowerTailFromFront` lifts a subnormal front itself for a scale above 1, where it lifted scale ·
  front), the tiny-shape expansion (`tinyShapeTail` re-forms a subnormal b·A from the scaled b), the small-shape
  route past the turn (already scaled first), and Temme's expansion near the mean (`betaNearMean`'s e^−f).
- incomplete gamma (`regularizedGammaLower` / `Upper`): the series and the continued fraction (`timesExp`), and the
  near-mean asymptotic expansion (`poissonAsymptotic`'s normal tail and correction term).
- the normal and t tails (`normalUpperTail`, `studentUpperTail`, the large-ν form).

The routes whose answer is near 1 multiply their rounded answer, which is exact. The vanishing tests are not scaled:
an answer they send to 0 is below half the smallest double, so it is below every subnormal target.

## Left out

An answer that is itself near or below the smallest normal double: `fCdf` reads 0 at an x whose 1 / ratio
overflows, so `F.INV` of a subnormal answer stays wrong, and the bisection's last midpoint above 0 is
answered where the answer rounds to 0 (`CHISQ.INV(5E-324,1)`). Those are a different rule, about the answer's grid
rather than the target's.

## Verification

- `tests/engine/test_inverseSubnormalTarget.ts`: the issue's examples, mpmath references for every inverse and each
  route a subnormal tail can come from (`tests/tools/generate_inverse_subnormal_target_reference.py`), generated
  closed forms (`BETA.INV(p, 1, b)`, `GAMMA.INV(p, 2, 1)`, `CHISQ.INV.RT(q, 2)`, `F.INV.RT(q, 2, 4)`, `T.INV(p, 2)`,
  `T.INV.2T(p, 2)`), and `BINOM.INV` against its cumulative in exact integers at targets one unit either side of it.
  Each fails on the old code; reverting any one scaled route fails at least one of them.
- Normal targets: the old and new code were run side by side over generated targets and parameters, for every
  inverse above and for each tail at scale 1, comparing bit for bit.
