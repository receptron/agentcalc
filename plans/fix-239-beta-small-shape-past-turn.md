# fix #239: the incomplete beta past its turning point with a small second shape

## Problem

Past the turning point (a + 1) / (a + b + 2), `regularizedBetaFromLogs` answers I_x(a, b) as 1 − (the upper part), by the
power series or the upper continued fraction. A small b keeps the answer small there, so the subtraction cancels. The
tiny-shape expansion covers only the smallest b. Taking the lower fraction past the turn was measured and leaves [0, 1].

## Approach

- New pure module `src/engine/functions/small-shape-past-turn-math.ts`. The answer is −expm1(ln I_y(b, a)), y = 1 − x, with
  ln I_y(b, a) = b ln y − ln Γ(1 + b) + [ln Γ(a + b) − ln Γ(a)] + ln(1 + b Σ (1 − a)ₙ yⁿ / (n! (n + b))).
  Each term is formed without cancelling:
  - ln Γ(1 + b) by its Taylor series with ln(1 + b) split off (ζ(k) − 1 coefficients);
  - ln Γ(a + b) − ln Γ(a) by Γ(z + 1) = z Γ(z) up to Stirling's form, ratios through log1p;
  - the rise of Stirling's remainder through expm1 (`stirlingCorrectionRise` in special-functions.ts, injected so the
    module does not import special-functions).
- `takesSmallShapePastTurn` routes to it past the turning point for b up to ¼, with a·y within the span where the series'
  terms stay bounded, and y up to ½. The route comes first, ahead of the tiny-shape tail.

## Verification

- `tests/tools/generate_beta_small_shape_reference.py` (mpmath 1.3.0, 80 digits) writes
  `tests/engine/fixtures/beta-small-shape-reference.json`.
- `tests/engine/test_betaSmallShapePastTurn.ts`:
  - the pieces against mpmath and closed forms;
  - the rule in both directions, with its bounds;
  - the issue's example;
  - a seeded closed-form property for a = 1 and a = 2 on both sides of the turn (`BETA_SMALL_SHAPE_SEED`).
- A differential against main over generated inputs:
  - every changed answer lies inside the new route's region;
  - none leaves [0, 1];
  - none loses a finite answer.
- Generated past-turn sets scored against mpmath across decades of b and a.
- Mutants of the route, the recurrence, the remainder's rise, the bounds and the series are each caught.

## Scope

- Below the turning point the existing routes stay.
- The front's own conditioning (#200) is separate.
