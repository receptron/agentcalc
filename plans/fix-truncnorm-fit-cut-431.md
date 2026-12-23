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
- a held loc more than `HELD_REACH` (a million) times the data's range from them returns `#NUM!`: the climb from the
  data's scale is not known to reach the peak there (#441), and within it a and b round by far less than a millionth of
  their gap;
- a free loc's fit is answered only where its loglik in the user's units keeps the climb's (standardised loglik less
  n·ln spread) to `TRUNCNORM_LOGLIK_SHARE` (a millionth) per value, a unitless share. A held loc is exempt, as it was
  searched rounded and the user-unit loglik is the truer one. Anything else returns `#NUM!`.

Review found restores that lose the peak one form at a time (rounds 1–4). Nearly every form was a held loc billions of
ranges from the data, plus a free loc that rounds coarsely. So the rule says what is permitted: a reach for a held loc,
agreed with Codex after it searched reaches up to a million ranges and found no fit off by more than the share, and an
agreement check for a free loc. Resolution and uniform-limit checks were tried as well. Within the reach no generated
sample reached either, so both were dropped. Units a power of two apart decide alike while the intermediate sums
stay finite and normal (a sample scaled past about 2^±500 fails in the standardising variance, as on main).

## Proof

A one-off old-vs-new run of the fitter (not kept, three seeds) over generated samples at random scales and offsets, half
with a held loc up to very far from the data. Every fit main answered either keeps its loc and scale (a and b equal or
moved by rounding; a held loc now kept bit for bit) or is now `#NUM!`. In the sampled runs each such refusal was a held
loc beyond reach, a main answer below the uniform limit (a climb that stopped short, #441), or one whose held loc main
had moved. Every fit main refused that now answers was not raised by halving or doubling the scale and was not below the
uniform limit. These observations are limited to the sampled runs.

Kept in `tests/engine/test_truncnormFitCut.ts`: the generator and its properties (exact ends, a finite loglik not below
the uniform limit, a held loc kept, the same decision and a scaled scale in units a power of two apart), plus far held
locs, held locs beyond reach in two units, free locs that round at 2^52, a held loc that standardising rounds, and a
held loc within reach in two units. Dropping the reach or the agreement check fails it. `test_truncnormNarrow.ts`
checks each finite-peak sample of the mpmath fixture against its η₂.

## Out of scope

The fixture's ±1e308 sample has a finite peak but its range overflows a double; it stays `#NUM!` (#483). A far held loc's
true peak (#441) is not found; its wrong number becomes `#NUM!`.
