# fix: the negative binomial's deviance at large counts (#623)

## Problem

`GLM`'s negative-binomial unit deviance was taken as 2·(y·ln(y/μ) − (y + 1/α)·ln((1 + αy)/(1 + αμ))). At large counts
the two terms are each far larger than their difference, so the deviance was the rounding of those terms: #623's
counts near 1e14 gave a different deviance at each unit of x, though the fits agree.

## Fix

With δ = y − μ and φ(t) = ln(1 + t) − t (`log1pmx`), the half deviance is exactly

δ²/(μ(1 + αy)(1 + αμ)) + y·φ(δ/(μ(1 + αy))) − φ(αδ/(1 + αμ))/α,

whose terms do not cancel: the first and last are at least 0 and dominate, the middle one is smaller by a factor of
about 1/(αy). A count of 0 keeps ln(1 + αμ)/α.

## Verification

- Scratch check against an 80-digit evaluation of the direct formula over generated (y, μ, α), from counts near 1 to
  far past 1e14: the new form matches to a few ulps; the old one is off by orders of magnitude at large counts.
- `tests/engine/test_glm.ts`: the rearranged form agrees with the direct one at small counts, is 2·ln(1 + αμ)/α at 0
  and 0 at y = μ; #623's deviance is the same in every unit of x (red on main).

## Not in scope

The negative binomial's log-likelihood at such counts cancels in its ln Γ terms the same way; filed separately.
