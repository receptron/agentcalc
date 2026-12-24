# fix: truncnorm's quantile does not fall where its equation switches part (#550)

## Problem

On an interval across 0, `equationOf` solves q on the lower tail's CDF, on the mass from 0, or on the upper tail's SF,
by q's share of each half's mass. On one side of 0 it solves the CDF up to q = ½ and the SF above. Each equation rounds
its target its own way, so at the last q of one part and the first q of the next the two roots can be in the wrong
order: the quantile falls by a step. The issue's pair is at the smallest normal q; a scan around the switches on
generated intervals found more, at ordinary q too, and review found the same fall at ½ on one side of 0.

## Fix

- `partsOf` names the part q is solved in: across 0 by `partOf`, each test rounding monotonically in q, so the parts
  follow one another; on one side of 0 the lower tail up to ½ and the upper above.
- `normalQuantile`: in the lower tail, the root is held at or below the root at the first q past the switch; in the
  upper tail, at or above the root at the last q before it. The switch q is found by halving [0, 1] in the doubles'
  order on the part. Each part's own roots rise with q (the search depends on the target alone), so the held quantile
  rises everywhere.
- `logTailQuantile` holds against `normalQuantile` at the smallest normal q instead of the raw equation. Defensive: the
  log route needs a ≤ −1, which puts every switch far above the smallest normal q, so the hold is not active there; it
  keeps the cap equal to what the normal route answers at that q.

## Cost and reach

A q in a tail part now runs a second search (the neighbouring part's root at the switch) on every interval that is not
flat, and the log route runs it once for its cap. Only tail answers within the hold's reach change: possibly a run of
them next to a switch, by more than one double, never past the neighbouring part's root.

## Tests

`tests/engine/test_truncnormPartSwitch.ts`: the pairs that fell, and generated intervals scanned double by double across
both switches across 0 and across ½ on one side (seeded, printed). All go red on main. Old and new agree on generated
inputs away from the switches.
