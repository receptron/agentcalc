# DIST.FIT's t and genextreme fits: polish each candidate and keep only a peak (#116)

#63 left t and genextreme answering spikes and points short of a peak. Each row of #116 reproduces on main.

| Row                                        | main                                                                   | Cause                                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| t `[0,1,1+1.4678e-11,1+2.9356e-11,5]` free | a spike (halving the scale raises the loglik)                          | the scale test compares with the smallest gap, which the close triple makes tiny |
| genextreme `[0,1]` loc held 5e-7           | a point on the spike's slope                                           | the shape bound binds only loc free or held on the smallest value                |
| genextreme Fréchet(50, 6.8) loc held 1     | short of scipy's peak                                                  | Nelder-Mead stalls on the ridge by the support's end                             |
| a held loc a few ulps off a value          | the search sees loc on the value; the answer's loc is not the held loc | the held loc is standardised about the mean and rounds                           |

## Root cause

Both likelihoods rise without bound: t's with loc on a value and the scale shrinking, genextreme's as the support's
end closes on a value (with loc held above the smallest value, as c runs to −∞). The climb works on data standardised
by mean and standard deviation, where a move smaller than the standardised values' rounding cannot be made. A climb on
the spike's slope stops there and looks converged. A climb on the narrow ridge by genextreme's end stops short. The
filters on main (a scale against the smallest gap, a shape bound) each catch only some of the spike's forms.

## Fix: accept a fit by its likelihood

`spike-polish.ts` (pure):

- **Charts centred on the candidate.** The data are measured from the candidate's loc (a held loc exactly) in units
  of its scale, so every move is resolved and a held loc is the answer's loc bit for bit. genextreme also has an end
  chart: c, the log of the gap from the nearest value to the support's end, and the log scale. Its t = 1 − cy is
  formed from that gap, so the gap is resolved far below the values' rounding. With loc held, the smaller of the gap
  and the end's distance to the held loc is the charted one, so neither can reach 0. The end chart is used only where
  the end lies near the data (the smaller distance at most half the larger): farther off the centred chart resolves
  it, and near Gumbel both distances are about scale / |c| and the chart's loglik loses its digits to their difference.
- **Rounds.** A round climbs the centred chart, then for genextreme the end chart. A candidate is climbed round after
  round until a round settles: neither chart's own loglik rises by more than rounding. The charts resolve moves
  finer than the fit's ulps, so between rounds a free loc is carried as an unevaluated sum (its double and the rest):
  a rise that only a loc finer than its double reaches (data far from 0, where loc's ulp is a share of the scale) is
  kept, not found again in the next round. A rise no fit can follow, as on a spike's floor, is found again each round
  until the rounds run out, and answers no peak. In exact arithmetic a spike never settles; in doubles a climb that
  stalls with no rise at all could, which the room test and the shape bound below catch in the cases checked.
- **The answer.** The settled point is answered at its loc's double; where the carried rest is not 0, the shape and
  scale are climbed again with loc held at that double, and the higher fit is kept. That climb starts with genextreme's
  end where the point had it (the scale moved by c times the rest), so rounding loc cannot put a value outside the
  support. A free candidate's loc is carried from the search's standardised units, not rounded on restoring.
- **t's normal limit.** With loc free the normal is also taken at the peak's loc: far from 0 the mean's double can sit an
  ulp of loc off, below the normal the peak itself reaches.
- **Room.** The settled point counts only where, for some chart, the fits it puts at each positive parameter halved
  and doubled keep a finite loglik. The fits' own loglik, not the chart's: on a spike's floor the chart still resolves
  a gap no fit can hold. A probe that rounds back to the point itself (a gap at the edge of the subnormals) is no room. A spike climbs until the arithmetic runs out (the scale or gap at the edge of the doubles),
  where a peak has room around it. Room in either chart: the centred chart loses it as genextreme's end nears a value.

`shaped-fits.ts`: t and genextreme search the data standardised about the held loc (so a held loc a few ulps off a
value stays off it), polish every finite climb, converged or not, and answer the highest kept. t's smallest-gap test
is gone; genextreme's shape bound filters both its candidates and the polished fits, since polishing can carry a
candidate below it, onto the spike. A held loc comes back as given, −0 included. Every other family keeps its search.

## What did not work (from #63) and why this differs

- A list of moves that must not raise the loglik, and a strict-peak test by central differences: both judge the
  point from outside. Here the point is climbed again; it is kept only if the climb stops there.

## Tests

- `tests/tools/generate_spike_fit_reference.py` polishes scipy's fits (or a rough start where scipy's own fit runs to
  the spike, c above 1 or t's normal limit) in both charts until a round gains nothing, and records the samples whose
  polish runs to the arithmetic's floor. Each spike carries a witness in exact arithmetic (mpmath): the loglik along
  its spike's path past where doubles stop must keep rising, and for each peak where such a path exists it must not.
  `test_spikePolish.ts` compares DIST.FIT with those peaks, both ways, and asserts `#NUM!` on the spikes.
- The charts and the room test, both ways, including a gap below the values' rounding and a near-Gumbel fit far from
  zero.
- Data far from 0 that fits (the carried loc), the samples whose charts rise where no fit follows (from the
  generator's spikes), and room judged on fits, not on the chart.
- The end chart's absence near Gumbel, a sample too large to spread into one call, and a held −0.
- Over generated samples: every fit is a fixed point of polishing and a held loc comes back exactly.

## Unchanged

Every other family is unchanged: an old-vs-new run over generated samples gives identical answers, as it does for
genextreme's log-density, whose c ≠ 0 branch is now written through its log t.

## Left as it is

- t with loc held a little off a value can have a peak whose room test leaves the arithmetic: halving the scale
  overflows t's log-density, which is `#NUM!` as on main. That limit is t's density, shared with `DIST`, not this fix.

- A spike with loc held above the smallest value rises only slowly as c falls. The rounds see it climb, but a climb
  that stalls on that slope with no rise at all would settle there.
