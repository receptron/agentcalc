# fix: VAR.PARAM and CVAR parametric keep a small confidence (#325)

## Problem

`VAR.PARAM` and `CVAR`'s `"parametric"` method take the normal fit's tail as the double `1 - confidence` and its z as
`normalQuantile(1 - confidence)`. Below a confidence of ½ that subtraction rounds, so a small confidence loses its
digits: one below half a unit of 1 becomes the endpoint 1 (`#NUM!`), and two neighbouring small confidences can give
the same answer.

## Decision (owner)

Below a confidence of ½, take z from the exact tail: `-normalQuantile(confidence)`, the mirror of Φ⁻¹(1 − confidence)
with no rounded complement. CVAR's factor φ(z) / α takes that z; its divisor α stays the double `1 - confidence`, which
for a confidence below ½ lies in [½, 1] and is within half a unit of the exact tail, relatively.

A confidence small enough for φ(z) to be subnormal (z near its largest) is newly finite, and a subnormal φ keeps too few
bits for the spread to scale back: there CVAR takes φ as the product of its two square-root factors, one lifted by a
power of two, and brings the spread down by the same power before the sum is rounded once.

At and above ½, `1 - confidence` is exact, so nothing changes there. Below ½, an answer changes only where
`1 - confidence` rounds; elsewhere `normalQuantile(1 - confidence)` is already `-normalQuantile(confidence)`.

## Scope

- In: `parametricVar` and `conditionalVar`'s parametric path in `risk-metrics-math.ts`, through the one rule in a new
  pure file, and `normalShortfall` / `shortfallFactor`, which take the z instead of recomputing it from the tail; the
  formula text in `risk-metrics.ts` and `docs/functions.md`.
- Out: `VAR.HIST` / CVAR's historical method, which follow numpy's `quantile(r, 1 - confidence)` (numpy rounds the
  same complement); the other `1 - confidence` sites (odds ratio, bootstrap, reliability, MARGINOFERROR, the Fisher
  interval) belong to other functions with their own definitions.

## Tests

- The mpmath generator `tests/tools/generate_inverse_subnormal_target_reference.py` takes the exact tail `1 − confidence`
  of the confidence's double; it adds the issue's rows.
- The issue's rows: finite, and distinct where the confidences differ.
- At ½, just around it, near 1, the endpoints 0 and 1 and invalid confidences: as before.
- A differential of main's rule beside the new one over generated confidences and series: answers change only below ½.
  Scored against mpmath on a sample, the new answer is finite wherever the old one was not, and closer or tied in most
  changed rows; where the old one is closer, both were within a few units in that sample, and a fit that cancels to
  near 0 can leave both many units of the result away. So "at least as close everywhere" is not the criterion; the exact tail is.
