# fix: the negative binomial's deviance at large counts (#623)

## Problem

`GLM`'s negative-binomial unit deviance was taken as 2·(y·ln(y/μ) − (y + 1/α)·ln((1 + αy)/(1 + αμ))). At large counts
with means near them the two terms are each far larger than their difference, so the deviance was the rounding of
those terms: #623's counts near 1e14 gave a different deviance at each unit of x, though the fits agree.

## Fix

`src/engine/functions/nb-deviance-math.ts`, a pure function. With δ = y − μ, u = δ/(μ(1 + αy)), w = δ/(1 + αμ),
v = αw and φ(t) = ln(1 + t) − t (`log1pmx`), half the deviance is exactly y·ln(1 + u) − ln(1 + v)/α, and also
w·u − φ(v)/α + y·φ(u).

- While u is at most 1 (means near their counts, or αy large) the second form's terms do not cancel and it is used.
- Past that the logarithms are far apart and the first form is used directly.
- ln(1 + u) and ln(1 + v) for u, v near −1 or past the doubles are the logarithms of 1 + u = y(1 + αμ)/(μ(1 + αy))
  and 1 + v = (1 + αy)/(1 + αμ), each grouped into products of ratios (for 1 + u either grouping is tried). A product
  is used only where every factor and the product are normal doubles; where none forms, the logarithms are taken
  apart, and they are then far apart. Products with α are formed in 1/α where α is large, and y is factored out of
  y·ln(1 + u) where that product alone overflows.
- ln(1 + v)/α and φ(v)/α go through w (ln(1 + v)/α = w·ln(1 + v)/v) while v is finite.
- A count of 0 is −ln(1 + v)/α = ln(1 + αμ)/α by the same route.

## Verification

- `tests/tools/generate_nb_deviance_reference.py` (mpmath) writes the half deviance over counts from 1e-20 to 1e300,
  means from far below to far above them and α from 1e-300 to 1e308, at edge triples where intermediates leave the
  normal doubles, and at seeded log-uniform triples across the doubles, leaving out answers outside the normal doubles;
  and the deviance of a log-link fit (Fisher scoring) to counts near 1e14 solved at that precision.
- `tests/engine/test_nbDeviance.ts`: the function against the first fixture, the family's deviance as twice it, 0 at
  y = μ, and `GLM`'s deviance against the second in several units of x.
- Mutations that each go red: the direct formula; the ratio of sides formed with α where α is large; dividing by α
  directly; ln(1 + u) by `log1p` everywhere; the split used past u = 1; v formed when αμ overflows; a subnormal ratio
  accepted; y·ln(1 + u) left to overflow; 1 + u formed through a subnormal y/μ; 1 + u by one grouping only.

## Not in scope

The negative binomial's log-likelihood at such counts cancels in its ln Γ terms the same way: #674.
