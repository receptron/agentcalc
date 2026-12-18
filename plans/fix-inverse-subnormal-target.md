# fix: inverse distributions at a subnormal target probability (#183)

## Problem

Every inverse distribution compares its target probability with a tail (the cumulative or the upper tail) computed
as a double. Below the smallest normal double the doubles' grid is coarse, so a tail within half a unit of a
subnormal target rounds onto it, and the comparison is decided by that rounding rather than by the exact tail.
`=BINOM.INV(64,0.9999912157575701,5E-324)` answered 0 (the exact chance of no successes is about half a unit, below
the target, so the answer is 1); `=BETA.INV(5E-324,1,5E-324)` answered where the cumulative first rounds up to the
target, about where it is half the target. The same held for every inverse that searches a tail: `BETA.INV`,
`BINOM.INV`, `GAMMA.INV`, `CHISQ.INV`, `CHISQ.INV.RT`, `F.INV`, `F.INV.RT`, `T.INV`, `T.INV.2T`, and their callers
(`DIST`'s `"ppf"`). `T.INV.2T` and the callers that take a two-sided t critical value (`CONFIDENCE.T`, the OLS and
quantile-regression predictions, `DUNNETT`) also halved the target before the search,
which rounds a subnormal target's last bit away (to 0 for the smallest double, `#NUM!`).

Review found a second fault on the same searches: the bracket stopped doubling below the largest double and, without
a crossing, answered that cap as the quantile. `T.INV.2T(5E-324,1)`, whose answer overflows, answered the cap, and
so did a normal target whose root lies between the cap and the largest double.

## Fix

One rule, in `src/engine/functions/subnormal-target-math.ts`:

- `targetScale(target)`: a power of 2 above 1 for a subnormal target, else 1. An inverse multiplies its target by it
  and asks the tail for the same multiple, so both are compared where the doubles keep their precision. A normal
  target's scale is 1, which every tail treats as before.
- `scaledExp(logValue, scale)`: scale · e^logValue, formed from ln of the scaled value through fdlibm's split ln 2
  where e^logValue is subnormal and the scale above 1, so it is rounded once in the normal range; otherwise the
  exponential times the scale, exactly as before.

The searches take the scale from the target: `invertIncreasing` / `invertDecreasing` (beta, gamma, chi-square, F),
`binomialQuantile`, and the t quantile's equation, which seeds its start from the smallest double where a halved
target rounds to 0 but its scaled form does not (a target that is itself 0 keeps its NaN). `studentTwoTailQuantile`
halves a subnormal target after scaling it, and every two-sided caller passes it the whole probability; a normal
target whose half is subnormal is halved at scale 1, so it answers as before. `DUNNETT` runs at a fixed 0.95, so only
its internal t bracket (its one-comparison value and Šidák's) takes this path.

The callers that multiply a t critical value by a scale (`CONFIDENCE.T`, the OLS and quantile-regression predictions,
the normal posterior's interval) take the product from `studentReach` in `src/engine/functions/student-reach-math.ts`.
Where the critical value is a double it is the plain product, in each caller's old order. Where the quantile answers NaN,
its root being past the largest double, the product comes from logs: past the largest double the tail is C·t^−ν with
C = ν^((ν − 2)/2) / B(ν/2, ½), and the product is e^(ln t + ln scale). A zero scale answers 0 before any log is taken,
and a product past the largest double too is Infinity (`#NUM!`). ln t is not formed as (ln C − ln q) / ν: at a small ν
ln C is a difference of large logs, and dividing it by ν magnifies its rounding past every digit. With b = ν/2 it is
−ln(2q)/ν + (ln ν + (ln Γ(½ + b) − ln Γ(½))/b − ln Γ(1 + b)/b) / 2, the two ratios over b from their series
(`small-shape-past-turn-math.ts`). ln(2q) is the one term divided by ν, so it must carry no rounding of its own: a
supplied tail (the two-sided p of `CONFIDENCE.T` and the predictions) is exact and its log is taken directly, while the
normal posterior's supplied level gives ln(2q) = ln(1 − level) through `Math.log1p(−level)`, not the log of a rounded
(1 − level)/2. What is left is the rounding of the logs summed before the exponential, each near the top of the range;
a sweep against mpmath over ν from far below 1 to the largest ν whose root can pass the largest double, every tail from
the smallest double up and scales from subnormal to large, found it well inside the suite's tolerance.

The posterior's critical value is decided from the level too (`studentCentralQuantile`, through `centralCritical`):
from ½ up 1 − level is exact and the two tails' quantile answers it; below, the search solves the mass
P(0 < T < t) = level / 2 itself, and that equation's bracket decides whether the root is past the largest double. A
rounded (1 − level)/2 can put a root that is far past the largest double at a double. That search stops at a Newton
step that returns its own t; the tail searches keep falling back to the midpoint there, so their answers are unchanged.
Where (ν + 1)/t² is below a double's digits the tail is its far asymptote to a double; there the posterior's reach
also comes from logs although its root is a double, because at a small ν the mass grows like ν·ln t and the search's
rounding of it is magnified about level/ν times in t, where the logs are not. A sweep against mpmath over levels from
far below to well under ½ and ν from far below 1 to large found the posterior's reach within the suite's tolerance.

`CONFIDENCE.T` multiplies by sd before dividing by
√n, as before, and divides first only where that product overflows.

The t-test power functions keep their critical value as it was, because their power is 1 less the noncentral
cumulative and cannot resolve a probability near the critical value's tail. That holds both where the tail is
subnormal and where the critical value lies past the old cap: a root found there gives a spurious power
(`POWER.TTEST(0,1.25,6E-155)` would be 0, the exact power being alpha). So `cappedStudentUpperQuantile` searches with
`CAPPED_BELOW_LARGEST`, the old rule kept beside the new one in `doubling-bracket-math.ts`, which stops at the cap and
adds before halving. The power functions also answer `#NUM!` where alpha's exact tail is subnormal: below twice the
smallest normal double two-sided, and below it one-sided. They test alpha itself, since halving it first rounds the
predecessor of twice the smallest normal up onto the normal range. The guard is a tradeoff. At a subnormal tail the old
answers were of three kinds: spurious where the power is near the level (`POWER.TTEST(1,2,1E-310)` was one unit of 1),
right where the power rounds to 1 (`POWER.TTEST(10,1000,1E-310)` was 1), and already `#NUM!` elsewhere. The guard
answers `#NUM!` for all of them, giving up the right ones so that no spurious one is answered.

Both searches take their bracket from `src/engine/functions/doubling-bracket-math.ts`: `doubledBracketTop` doubles
the start below the largest double as before, tries the largest double last, and answers NaN (`#NUM!`) when even it
is below the root; `bracketMidpoint` halves before adding where the sum would overflow, which also lets a search
whose bracket already holds a root near the largest double find it (`gammaQuantile(0.8,1,8e307)`, before Infinity). `fBetaLogs` forms d1·x / d2
as d1·(x / d2) where d1·x overflows, and through logs where even that overflows, so the F tail does not fall to 0
where that bracket reaches.

Each tail takes the scale as an optional last argument (default 1) and applies it before its last rounding on every
route whose answer can be subnormal:

- incomplete beta (`regularizedBetaFromLogs`, which already took ½ or 1 for the t tail): the continued fraction's
  lower answer (`lowerTailFromFront` lifts a subnormal front itself for a scale above 1, where it lifted scale ·
  front, and applies a scale above 1 after the division where scale · front · fraction alone would overflow), the
  tiny-shape expansion (`tinyShapeTail` re-forms a subnormal b·A from the scaled b), the small-shape
  route past the turn (already scaled first), and Temme's expansion near the mean (`betaNearMean`'s e^−f).
- incomplete gamma (`regularizedGammaLower` / `Upper`): the series and the continued fraction (`timesExp`), and the
  near-mean asymptotic expansion (`poissonAsymptotic`'s normal tail and correction term).
- the normal and t tails (`normalUpperTail`, `studentUpperTail`, the large-ν form).

The routes whose answer is near 1 multiply their rounded answer, which is exact, for the shapes they are taken at; a
tiny-shape upper gamma, where 1 − P overflows in its series (`gammaUpperQuantile(MIN_VALUE, MIN_VALUE, 1)`) or, with
a finite 1/a, cancels (`gammaUpperQuantile(2e-308, 5e-308, 1)`), is not covered, and no Excel name reaches it with a subnormal target. The vanishing tests are not scaled:
an answer they send to 0 is below half the smallest double, so it is below every subnormal target.

## Left open

An answer that is itself near or below the smallest normal double: `fCdf` reads 0 at an x whose 1 / ratio
overflows, so `F.INV` of a subnormal answer stays wrong, and the bisection's last midpoint above 0 is
answered where the answer rounds to 0 (`CHISQ.INV(5E-324,1)`). Those are a different rule, about the answer's grid
rather than the target's.

- A standardized argument that is itself subnormal: the gamma's x / scale rounds before the series sees it, so
  `GAMMA.INV(5E-324,1,1E100)` answers where that quotient first rounds up from 0; the uniform
  `BETA.INV(5E-324,1,1,0,1E100)` and `DIST`'s gamma ppf at a large scale answer 0. The fix covers targets, not the grid
  of a rescaled argument.
- An initial bracket that overflows: `GAMMA.INV(5E-324,2,1E308)` has a normal standardized root, but its first bracket,
  a multiple of the scale, is already past the largest double, so it answers `#NUM!` before searching.
- `PROPORTION.CI`'s `"beta"` method halves alpha before both beta searches, so a subnormal alpha loses its last bit
  there (`INDEX(PROPORTION.CI(2,2,5E-324,"beta"),1,1)` is 0). Carrying the scaled half through would need a scaled
  target argument on `betaQuantile` and `betaUpperQuantile`; it is left out, and the claim covers no pre-halved caller.
- `DUNNETT`'s critical value for more than one comparison at a subnormal level stays NaN: the Šidák division rounds
  to 0 and the final gap uses an unscaled tail (`dunnettCritical(Number.MIN_VALUE, loadingsOf(2,[2,2]), 4,
"two-sided")`). No public formula reaches it, `DUNNETT` running at 0.95.
- A root within the tail comparison's rounding of the largest double: the finite-or-overflow decision at the largest
  double reads a rounded tail, so in that band it is not exact in either direction. `T.INV.2T(3.54131503325978E-309,1)`
  and `F.INV.RT(5.56268464626801E-309,2,2)` answer `#NUM!` though their roots are finite, and
  `F.INV.RT(5.56268464626799E-309,4,2)` answers just below the largest double though its root is past it. The old code
  answered the bracket's cap there.
- The normal posterior's scale √(βn / (αn κn)) is formed as a double first, so where that quotient underflows the
  interval has zero width though its half-width is a double (`BAYES.NORMAL` of no data with prior κ = 1E100,
  α = 0.002, β = 1E-300 at 0.95), as before this change.
- `BINOM.INV` keeps its tie tolerance: a cumulative just below the target, within that relative band, counts as
  reaching it, at a subnormal target as at a normal one. Exact ordering holds only outside that band.

## Verification

- `tests/engine/test_inverseSubnormalTarget.ts`: the issue's examples, mpmath references for every inverse and each
  route a subnormal tail can come from (`tests/tools/generate_inverse_subnormal_target_reference.py`), generated
  closed forms (`BETA.INV(p, 1, b)`, `GAMMA.INV(p, 2, 1)`, `CHISQ.INV.RT(q, 2)`, `F.INV.RT(q, 2, 4)`, `T.INV(p, 2)`,
  `T.INV.2T(p, 2)`), and `BINOM.INV` against its cumulative in exact integers at targets one unit either side of it,
  outside the tie tolerance's band, with both sides of that band pinned. Also pinned: `CONFIDENCE.T`, the df = 1
  quantiles near and past the largest double, the two upper-tail quantiles no Excel name reaches, and the bracket's
  own rules, each two-sided caller at the smallest double (OLS and quantile-regression predictions, a one-comparison
  `DUNNETT`, against the df = 2 closed form) `POWER.TTEST`'s `#NUM!` at a subnormal tail level, the four interval callers with a critical value past the largest double
  (against the generator's reach cases, a zero standard error included) and `CONFIDENCE.T`'s multiply-first order.
  Each fails on the old code; reverting any one caller to halving first, or dropping the power guard, fails its test; reverting any one scaled route fails at least one of them.
- Normal targets: the old and new code were run side by side over generated targets and parameters, for every
  inverse above, the changed two-sided callers and each tail at scale 1, comparing bit for bit. The only differences
  are near the largest double, in three classes: a search whose old answer was the bracket's cap, checked to have its
  root past the largest double (now `#NUM!`); the F tail, which read 0 where d1·x overflows (`fUpper(2e307,12,2)`,
  before 0) and whose quantiles now meet their targets; and the overflowing midpoint (`gammaQuantile(0.8,1,8e307)`,
  before Infinity). Besides those, `DUNNETT` critical values whose Šidák level is subnormal changed.
- The four callers that multiply a t critical value were run against the old code over generated levels (ordinary,
  tiny normal, the thresholds and subnormal), scales from subnormal to near the largest double, perfect and noisy
  fits and fractional posterior degrees of freedom. They match bit for bit outside four classes: a subnormal alpha; a
  critical value past the largest double (the old answer was the cap's product, now the reach from logs or `#NUM!`
  where that overflows); a critical value at the old cap; and `CONFIDENCE.T`'s overflowing product, now finite
  (`CONFIDENCE.T(0.05,1E308,100)`, before `#NUM!`).
- The t-test power and its sample-size and effect solvers were run against the old code over generated designs:
  fractional degrees of freedom, effects from 0 to large, and alpha from ordinary levels through the threshold, its
  neighbours and the subnormal range. They match bit for bit, except where alpha's exact tail is subnormal, which now
  answers `#NUM!` throughout (before, it was a number or `#NUM!` depending on where the old search landed).
