# feat: POWER.ANOVA and POWER.CHISQ (#402, fifth bullet)

## Goal

Sample size, power or effect size beside POWER.TTEST for a one-way ANOVA (statsmodels 0.15 `FTestAnovaPower`) and a chi-square goodness-of-fit test (`GofChisquarePower`).

## Design

- `noncentral-tails-math.ts` (pure): the noncentral F and chi-square upper tails as Poisson(λ/2) mixtures of central tails (incomplete beta with the F's beta logs, upper incomplete gamma), summed from the Poisson mode up and down until the rest is below a quarter ulp of the sum; capped at 1; NaN past a term budget (#NUM!).
- `power-analysis-math.ts`: `anovaPower` (k − 1, N − k df, λ = f²N) and `chiSquarePower` (bins − 1 df, λ = w²n), critical values from the existing central quantiles.
- `power-solve-math.ts`: `solvePower` takes the smallest n to search from: statsmodels starts an ANOVA at 2 per group and a goodness-of-fit test at 2.
- `power-analysis.ts`: `POWER.ANOVA(effect_size, [nobs], [alpha], [power], [k_groups])`, `POWER.CHISQ(effect_size, [nobs], [alpha], [power], [n_bins])`; the last argument a whole number ≥ 2, default 2 as statsmodels. `GofChisquarePower.solve_power` has no ddof, so neither has POWER.CHISQ.
- Deviation: statsmodels solves an ANOVA effect size only inside (1e-8, 1 − 1e-8); here it is searched from 0 up without that bound.

## Verification

- `tests/tools/generate_power_anova_chisq_reference.py`: statsmodels over seeded designs (power, n or effect size left out) → `power-anova-chisq-reference.json`.
- `test_powerAnovaChisq.ts`: the reference cases; the tails against scipy's ncf.sf / ncx2.sf; argument rules both ways; generated round trips.

This PR covers only the ANOVA / chi-square sample-size bullet of #402.
