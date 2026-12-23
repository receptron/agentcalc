# DIST.FIT truncnorm: the cut in the user's units (#431)

## Problem

`SHAPED_FITTERS.truncnorm` searches loc and scale on the standardised data and puts a and b at the smallest and largest
standardised value. `restored` brings loc and scale back to the user's units but keeps a and b as they were, so
`loc + a·scale` can round to just inside the smallest value; that value then lies outside the support, its log density
is −∞, and `fitDistribution` answers `#NUM!` for a likelihood with a finite peak.

## Fix

A `reshaped` step on the search, applied after restoring: truncnorm forms a and b again from the restored loc and scale
as `(smallest − loc) / scale` and `(largest − loc) / scale` — the very division `logDensity` standardises each value by,
so the smallest and largest value land on the ends exactly. loc and scale are untouched.

## Proof

A one-off old-vs-new run of the fitter (not kept) over generated samples at random scales and offsets, loc free or held:
loc and scale identical in every fit; a and b identical or moved by rounding; every fit the old code left with an
infinite loglik now finite; none the other way. Kept in `tests/engine/test_truncnormFitCut.ts`: the generator and the
property (a and b are exactly the ends' standardised values, and the loglik is finite). `test_truncnormNarrow.ts` checks
each finite-peak sample of the mpmath fixture against its η₂.

## Out of scope

The fixture's ±1e308 sample has a finite peak but its range overflows a double; it stays `#NUM!` (#483).
