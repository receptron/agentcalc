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
  of its scale, so moves within the chart are resolved and a held loc is the answer's loc bit for bit. genextreme also has an end
  chart: c, the log of the gap from the nearest value to the support's end, and the log scale. Its t = 1 − cy is
  formed from that gap, so the gap is resolved far below the values' rounding. With loc held, the smaller of the gap
  and the end's distance to the held loc is the charted one, so neither can reach 0. The end chart is used only where
  the end lies near the data (the smaller distance at most half the larger): farther off the centred chart resolves
  it, and near Gumbel both distances are about scale / |c| and the chart's loglik loses its digits to their difference.
- **Rounds.** A round climbs the centred chart, then for genextreme the end chart. A climb ends at the simplex's best
  point or at a halving or doubling of a positive parameter about it that is higher still: a simplex stalled on
  rounding (a subnormal gap) can miss a rise those probes see. A candidate is climbed round after round until a round
  settles: neither chart's own loglik rises by more than rounding. Between rounds a free loc is carried as an
  unevaluated sum (its double and the rest), and with loc held the end's gap as the end chart left it (the scale
  |c| (distance + gap) cannot hold a gap far below the distance), so a rise only a point finer than its fit's doubles
  reaches is kept, not found again. The end climb starts from the carried point, gap and all, unless the centred climb
  rose past rounding above the point's own loglik (the end chart's at the carried gap, which the fit's coarser gap can
  sit below); with no end climb the round's point is the centred climb's. A rise no fit can follow repeats each round until the rounds run out, and answers no peak. In exact
  arithmetic a spike never settles; in doubles a climb that stalls with no rise at all could, which the room test and
  the shape bound below catch in the cases checked.
- **The answer.** A fit's loc is a double. Where the settled point's loc is one, it is the answer. Otherwise the
  answer is the higher of the peaks with loc held at the two doubles about it, each settled with its room judged about
  that double, and admitted by the free fit's own test (genextreme's free shape bound, t's normal limit): far from 0 the best representable fit need not sit at the nearest double,
  and either double can fail on its own (a value outside the support, a spike on a value). Each held climb starts with
  genextreme's end where the point had it (c times the carried loc minus the held loc added to the scale). A free candidate's loc is carried
  from the search's standardised units, not rounded on restoring.
- **t's normal limit** is the normal at the mean, from deviations about a value, so data far from 0 keep the mean's
  rest: no double need hold the mean. Its loglik is formed in logs from deviations scaled by the largest, and a peak
  must clear it by rounding's share of it and of one per value. It is t's `keeps`, applied to the settled point at its
  carried loc before any double is tried, so a climb toward the normal cannot become a fit through rounding loc.
- **A margin for the end.** genextreme's answer must put its end at least `RESOLVED_ULPS` ulps of the end's distance
  to loc off the nearest value: a margin over the scale's rounding, inside which the fit's loglik turns on the scale's
  last bits and polishing the answer again can move it. Such a held ridge is `#NUM!`, as on main. A candidate the climb
  started from as it stands (at the held loc, or free with no remainder) and within rounding of where it settles is
  answered as itself, so polishing an answer at the margin
  again cannot carry it across. t has no end and no margin.
- **Far from 0 the answer is a held peak.** It is the peak with loc held at a double about the free peak: polished
  again with loc held there it stays; with loc free it may climb to another basin.
- **Room.** The settled point counts only where, for some chart, each probe (a positive parameter halved and doubled)
  is another point with a finite loglik in the chart, and, where the point is a fit (loc a double), in the fit too: on
  a spike's floor the chart still resolves a gap no fit can hold. A probe that rounds back to the point (a subnormal
  gap) or collapses the gap is no room. Room in either chart: the centred chart loses it as genextreme's end nears a
  value.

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

- Far from 0 the answer is the best fit a double holds about the peak each climb reaches. A second mode no start
  reaches is not searched, near 0 or far. The free search standardises about the mean, whose rounding far from 0 can
  depend on the values' order, as on main; searching offsets from the smallest value instead lost peaks main finds.

- t with loc held a little off a value can have a peak whose room test leaves the arithmetic: halving the scale
  overflows t's log-density, which is `#NUM!` as on main. That limit is t's density, shared with `DIST`, not this fix.

- A spike with loc held above the smallest value rises only slowly as c falls. The rounds see it climb, but a climb
  that stalls on that slope with no rise at all would settle there.
