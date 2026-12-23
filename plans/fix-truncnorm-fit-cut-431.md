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
- the fit is answered only where the doubles hold that cut finely enough — a unit in the last place of a and b is at most
  `TRUNCNORM_LOGLIK_SHARE` of b − a, so the loglik moves by at most that share per value — and, for a free loc, where its
  loglik in the user's units keeps the climb's (standardised loglik less n·ln spread) to that share per value. A held
  loc is exempt from the second check because it was searched rounded, so the user-unit loglik is the truer one.
  Anything else returns `#NUM!`.

Both checks are written as what is permitted. Review found restores that lose the peak, one form at a time: a free loc
that rounds coarsely, and held locs far from the data whose cut is coarser than the doubles. Both checks are unitless, so
units a power of two apart decide alike. A uniform-limit check was tried as well. With the resolution check in place no
generated sample reached it, so it was dropped.

## Proof

A one-off old-vs-new run of the fitter (not kept) over generated samples at random scales and offsets, half with a held
loc up to far from the data. Every fit main answered either keeps its loc and scale (a and b equal or moved by rounding;
a held loc now kept bit for bit) or is now `#NUM!`. In the sampled runs every such refusal was a main answer below the
uniform limit (a climb that stopped short, #441), one whose held loc main had moved, or one whose cut the doubles do not
hold finely enough. Every fit main refused that now answers was not raised by halving or doubling the scale and was not
below the uniform limit. These observations are limited to the sampled runs.

Kept in `tests/engine/test_truncnormFitCut.ts`: the generator and its properties (exact ends, a finite loglik not below
the uniform limit, a held loc kept, the same decision and a scaled scale in units a power of two apart), plus far held
locs, free locs that round at 2^52, a held loc that standardising rounds, and a far held loc near the resolution in two
units. Dropping either check fails it. `test_truncnormNarrow.ts` checks each finite-peak sample of the mpmath fixture
against its η₂.

## Out of scope

The fixture's ±1e308 sample has a finite peak but its range overflows a double; it stays `#NUM!` (#483). A far held loc's
true peak (#441) is not found; its wrong number becomes `#NUM!`.
