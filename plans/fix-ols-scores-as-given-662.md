# fix: OLS's exact scores from the data as given (#662)

## Problem

`OLS` passes its exact scores `{ kind: "refit", ys: scaled.data.ys }` with the design `linestScale` scaled. A value far
below the rest of its column underflows in that scaling, so the exact refit misses it: y = 2⁶⁰⁰, −2⁶⁰⁰, 2⁻⁶⁰⁰, 2·2⁻⁶⁰⁰
on x columns of 1s and ±1 gives an HC0 F of `#NUM!`; `WLS` with unit weights, which refits from the data as given,
answers 9.

## Approach

- The `refit` score source may carry the design as given and each column's power of two (as the `weighted` source
  does); `sourceDesign` reads either.
- `OLS` passes the design and y as given with `linestScale`'s exponents (`unscaledDesign`, shared with `WLS`).
- `DID` passes its design as given with its covariates' exponents; y was already as given.
- Reading data as given must not cost the work budget more than the fit's own scaling did: each design column and y is
  first divided by the highest power of two above 1 that divides all its values (`liftedColumn`), exactly, so whole
  numbers like 1024 or 2²⁰⁰ cost the bits the scaled read gave them.

## Tests

`tests/engine/test_olsScoresAsGiven.ts`: the issue's case (F = 9), an x whose small values underflow (red on main), and
for every cov_type OLS's standard errors and F equal to WLS's with unit weights on generated rows whose entries sit at
far-apart powers of two (red on main for most seeds); identical clusters with covariates at 2²⁰⁰ keep a clustered
standard error of exactly 0 for `DID` and `OLS` (red without `liftedColumn`).
