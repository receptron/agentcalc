# fix: BAYES.ABTEST takes P(pB > pA)'s part past the largest usable logit in closed form (#972)

## Problem

Over t = logit(x), A's density falls as e^(−βA·t) above its centre, so a βA far below 1 spreads A's mass out to t of
order 1/βA. `logitBreaks` bounds that tail at about 45/βA: beside a prior β near the smallest double the bound
overflows and the quadrature answers NaN (`=BAYES.ABTEST(1,1,0,0,1E-320,1E-307)` and
`=BAYES.ABTEST(0,0,10000,10001,1,1E-307)` answered 0 through 1 minus the exact sum), and where it does not overflow
the integrand spread over so wide a span reaches the subnormal range and loses digits
(`=BAYES.ABTEST(1,1,0,0,1E-320,1E-305)`).

## Change

- `src/engine/functions/beta-far-tail-math.ts` (new, pure): past FAR_LOGIT, where 1 − x is e^(−t) to the last bit and
  x^α and the later terms of I_{1−x}(β, α)'s series round away for any finite shapes, A's density over t is
  e^(−βA·t)/B(αA, βA) and P(pB > x) is e^(−βB·t)/(βB·B(βB, αB)). `upperTailPastFarLogit` is their product's integral
  from FAR_LOGIT on.
- `logitBreaks` takes an optional ceiling: the upper bound stops there, and the centre with it where that lies past.
- Both quadratures' `overBetaUpperTail` integrate up to FAR_LOGIT and add the closed form wherever A's tail bound
  reaches it; the lifted retry lifts it with the integrand. The loss and the lift interval keep their bound as before.
- Wherever βA < 1, B's logit centre lies below A's, and the ceiling cuts A's upper bound (measured from the shapes
  each route measures it from), both routes' P(pB > pA) break below it also at the logit spreads of the product Beta(αA + αB, βA + βB), where A's density meets
  g's tail (`belowCeilingLogits`). The breaks from A's centre need not place it, nor the large-count route's x
  breaks where both means round to 1. Its centre and spread are taken from halves where αA + αB or βA + βB
  overflows though each term does not. Breaks at B's own spreads were tried alongside and changed no answer tested.
  A concentrated A (βA ≥ 1) and a B centred at or above A's (g near flat over A's mass) keep main's breaks, as where
  the ceiling does not cut. Those are as accurate as on main, not more: at βA = 1 with B far below, the large-count
  route stays off as main is (#1025). A centre the ceiling would hide as infinite still gives no breaks, as on main.
- A decay `(βA + βB)·FAR_LOGIT` past the largest double gives a closed form of 0, not ∞ − ∞.
- Where ln B(αA, βA) is past −ln of the smallest normal double, A's density over t is subnormal everywhere: both logit
  integrands lift it by that factor before exponentiating and return the integral by it before adding the closed form.

## Scope left out

- A's α near the smallest double overflows the lower bound alike; on the mirrored route A's α is whole, so it is not
  reached there, and on the quadrature route it stays NaN, as before. Its closed form is a difference of two terms near
  each other; it is left for its own issue.
- The expected loss and the lift interval beside such a prior β still answer `#NUM!`.

## Verification

- `tests/tools/generate_bayes_exact_sum_reference.py` gains the issue's three rows and a seeded batch of mirrored arms
  with A's β a prior β from far below 1 to near the smallest double; the existing row with a prior β of 1E-309 now
  comes from the quadrature. On main the new rows fail.
- `tests/tools/generate_bayes_extreme_prior_reference.py` gains rows with A's β the smallest double (B ~ Beta(n, 1),
  in closed form), and answers below the smallest normal whose part past FAR_LOGIT is material, on both routes.
- Equal arms beside a prior β of 1E-310, which answered `#NUM!` for P(pB > pA), now answer ½; the tests pinning
  `#NUM!` keep it for the loss and the lift interval.
- Scratch differential (not committed): every BAYES.ABTEST arm in the test sources and fixtures, all three parts, on
  main and on the branch, and a seeded random sweep with small prior βs, each changed row checked against its
  reference: none further from it beyond rounding.
