# DIST.FIT truncnorm: the fit finished in the user's units (#431)

## Problem

`SHAPED_FITTERS.truncnorm` searches loc and scale on the standardised data and puts a and b at the smallest and largest
standardised value. `restored` brings loc and scale back to the user's units but keeps a and b as they were, so a value
standardised by the restored loc and scale, `(x − loc) / scale`, can fall just outside [a, b] (on #431's sample b is
below the largest value's). Its log density is then −∞ and `fitDistribution` answers `#NUM!` for a likelihood with a
finite peak.

Forming the cut again exposes what the `#NUM!` used to hide, so the fit is finished in the user's units as a whole.

## Fix

`finishedTruncnorm`, a `finished` step on the search applied after restoring:

- a held loc is the loc given, not its round trip through standardising;
- a and b are formed again as `(smallest − loc) / scale` and `(largest − loc) / scale`, the very division `logDensity`
  standardises each value by, so the ends land on the data exactly;
- a free loc that rounded in the restore gets its scale fitted again at that loc, kept where likelier by more than
  rounding;
- a fit below the uniform limit (−n·ln range, which truncnorm approaches as the scale grows, so no peak is below it) is
  no peak: the climb stopped short, as a far held loc leaves it (#441), and the answer stays `#NUM!`.

## Proof

A one-off old-vs-new run of the fitter (not kept) over generated samples at random scales and offsets, loc free or held:
every fit main answered with a finite loglik is unchanged in loc and scale, a and b equal or moved by rounding, except a
held loc now kept bit for bit; every fit main refused that now answers is above the uniform limit and not raised by
halving or doubling the scale; none answered by main is refused now. Kept in `tests/engine/test_truncnormFitCut.ts`: the
generator and the properties, plus the far held loc, the rounded free loc and the rounded held loc. `test_truncnormNarrow.ts`
checks each finite-peak sample of the mpmath fixture against its η₂.

## Out of scope

The fixture's ±1e308 sample has a finite peak but its range overflows a double; it stays `#NUM!` (#483). A far held loc's
true peak (#441) is not found; its wrong number becomes `#NUM!`.
