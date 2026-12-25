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

## Tests

`tests/engine/test_olsScoresAsGiven.ts`: the issue's case (F = 9) and, for every cov_type, OLS's standard errors and F
equal to WLS's with unit weights on it and on generated rows whose entries sit at far-apart powers of two. Both go red
on main.
