# DIST.FIT truncnorm: the fit finished in the user's units (#431)

## Problem

`SHAPED_FITTERS.truncnorm` searches loc and scale on the standardised data and puts a and b at the smallest and largest
standardised value. `restored` brings loc and scale back to the user's units but keeps a and b as they were, so a value
standardised by the restored loc and scale, `(x − loc) / scale`, can fall just outside [a, b] (on #431's sample b is
below the largest value's). Its log density is then −∞ and `fitDistribution` answers `#NUM!` for a likelihood with a
finite peak.

Forming the cut again exposes what the `#NUM!` used to hide, so the fit is finished in the user's units as a whole.

## Fix

`finishedTruncnorm`, a `finished` step on the search applied after restoring, says what is answered:

- a held loc is the loc given, not its round trip through standardising;
- a and b are formed again as `(smallest − loc) / scale` and `(largest − loc) / scale`, the very division `logDensity`
  standardises each value by, so the ends land on the data exactly;
- the fit is answered only where its loglik in the user's units keeps the climb's (its standardised loglik less
  n·ln spread) to rounding, and is not below the uniform limit (−n·ln range, which truncnorm approaches as the scale
  grows, so no peak is below it) by more than rounding. Anything else stays `#NUM!`, as before.

The rule is written as what is permitted. Review found two kinds of restore that lose the peak: a free loc that rounds
coarsely, and a held loc far from the data whose cut is finer than the doubles. Answering a refit for each case would
enumerate failures one at a time, so a restore that changes the likelihood is refused whatever caused it. That can
refuse a fit a finer refit would rescue; those stay `#NUM!` as on main.

## Proof

A one-off old-vs-new run of the fitter (not kept) over generated samples at random scales and offsets, loc free or held:
every fit main answered with a finite loglik keeps its loc and scale, a and b equal or moved by rounding, except a held
loc now kept bit for bit; every fit main refused that now answers is above the uniform limit and not raised by halving or
doubling the scale; none main answered is refused now. Kept in `tests/engine/test_truncnormFitCut.ts`: the generator and
the properties, plus far held locs, free locs that round at 2^52, and a held loc that standardising rounds. Each guard
is break-verified: dropping the agreement check or the limit check fails it. `test_truncnormNarrow.ts` checks each
finite-peak sample of the mpmath fixture against its η₂.

## Out of scope

The fixture's ±1e308 sample has a finite peak but its range overflows a double; it stays `#NUM!` (#483). A far held loc's
true peak (#441) is not found; its wrong number becomes `#NUM!`.
