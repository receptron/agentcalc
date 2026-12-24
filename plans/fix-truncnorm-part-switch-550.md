# fix: truncnorm's quantile does not fall where a tail meets the mass from 0 (#550)

## Problem

On an interval across 0, `equationOf` solves q on the lower tail's CDF, on the mass from 0, or on the upper tail's SF,
by q's share of each half's mass. Each equation rounds its target its own way, so at the last q of one part and the
first q of the next the two roots can be in the wrong order: the quantile falls by a step. The issue's pair is at
the smallest normal q; a scan around both switches on generated intervals found more, at ordinary q too.

## Fix

- `partOf` names the part q is solved in; each test rounds monotonically in q, so the parts follow one another.
- `acrossZeroQuantile`: in the lower tail, the root is held at or below the root at the first q past the switch;
  in the upper tail, at or above the root at the last q before it. The switch q is found by halving [0, 1] in the
  doubles' order on `partOf`. Each part's own roots rise with q (the search depends on the target alone), so the
  held quantile rises everywhere.
- `logTailQuantile` holds against `normalQuantile` at the smallest normal q, which now carries the hold, instead of
  the raw equation.

## Cost

A q in a tail part of an interval across 0 now runs a second search. Intervals not across 0 are unchanged.

## Tests

`tests/engine/test_truncnormPartSwitch.ts`: the pairs that fell, and generated intervals scanned double by double
across both switches (seeded, printed). Both go red without the hold. Old and new agree on generated inputs away
from the switches.
