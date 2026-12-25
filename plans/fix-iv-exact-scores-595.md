# IV2SLS: exact scores (part of #595)

## Problem

`IV2SLS`'s robust and clustered sandwiches were formed in doubles from the rounded first-stage projections X̂ and the
rounded structural residuals e = y − Xβ̂. A cluster whose scores x̂ᵢeᵢ cancel but for a small part answered rounding
noise instead of the small part (#525). No exact refit of the doubles' design is the IV fit, so #551's exact scores were
not used.

## Approach

Agreed with Codex on #595: both stages exact.

- Z (exog and excluded instruments) and X (exog and endogenous) read as whole numbers times a power of two per column.
- ZᵀZ reduced to adj and d = det; H = Z·adj(ZᵀZ)·ZᵀX, column by column at X's power, is d·X̂ exactly (the powers of Z
  cancel in the projection).
- HᵀH reduced to adj and D; since X̂ᵀX = X̂ᵀX̂, β̂ = d·(HᵀH)⁻¹Hᵀy, so the structural residuals' numerators over D are
  D·y − d·X·adj(HᵀH)·Hᵀy, and each score (X̂ᵀX̂)⁻¹x̂ᵢeᵢ is d·(HᵀH)⁻¹Hᵢeᵢ: the factors carry d.
- `IV2SLS` passes these through the `exact` score source added for `PANELOLS`; `sumOfProducts` (bigint) is exported
  from exact-scores-math.ts for it.
- The work budget checks both stages from widths alone before anything is formed: ZᵀZ's reduction, then H's Gram, the
  refit and the scores at H's estimated width (d's bits plus Z's and X's). It reaches fewer rows than an `OLS` of the
  same columns, since H is far wider than X; past it the arithmetic is as before.

## Verification

- The reference generator adds IV cases (a constant, maybe an exogenous regressor, one endogenous regressor, one or two
  excluded instruments) whose every cluster's scores cancel but for a small part, solved in exact rationals at
  linearmodels' debiased=False. Every clustered case is red with the doubles' source; robust cases have no
  cancellation and pass either way.
- `ivInputs` answers in the coefficients' coordinates, and null past the budget or on collinear instruments.
- The existing case whose clusters' structural moments are 0 still answers an error of 0, now exactly.

## Left in #595

The documentation of designs past the budget.
