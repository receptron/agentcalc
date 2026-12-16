# fix #239: the incomplete beta past its turning point with a small second shape

## Problem

Past the turning point (a + 1) / (a + b + 2), `regularizedBetaFromLogs` answers I_x(a, b) as 1 − (the upper part), by the
power series or the upper continued fraction. A small b keeps the answer small there, so the subtraction cancels. The
tiny-shape expansion covers only the smallest b. Taking the lower fraction past the turn was measured and leaves [0, 1].

## Approach

- New pure module `src/engine/functions/small-shape-past-turn-math.ts`. The answer is −expm1(b·M), y = 1 − x, with
  M = ln I_y(b, a) / b = ln y − ln Γ(1 + b) / b + [ln Γ(a + b) − ln Γ(a)] / b + ln(1 + b S) / b, S = Σ (1 − a)ₙ yⁿ / (n! (n + b)).
  Each part is formed over b, so b, even subnormal, is multiplied in once at the end:
  - ln Γ(1 + b) / b by its Taylor series with ln(1 + b) split off (ζ(k) − 1 coefficients);
  - the rise of ln Γ over b by Γ(z + 1) = z Γ(z) up to Stirling's form, ratios through ln(1 + r) / r, and through a
    difference of logarithms where the ratio would overflow;
  - the rise of Stirling's remainder over b (`stirlingCorrectionRiseOverB` in special-functions.ts, injected so the
    module does not import special-functions);
  - ln y added first to ln(a + b), which it nearly cancels past the turn.
- `takesSmallShapePastTurn` routes to it past the turning point for b up to ¼ and a not tiny (below about a thousandth M's rounding can shift the answer by an ulp, and for comparable tiny shapes that answer is near ½, where nothing cancels, on a plateau BETA.INV bisects; the turn is asked as "not past" so a NaN ln x keeps out), with a·y within the span where the series'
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

- Below the turning point the existing routes stay. At the turn the routes still switch, so ulp-level steps remain possible there, as on main; around the turn they are measured to be far fewer and far smaller than main's, stepping x over adjacent doubles around the turn for generated shapes.
- The front's own conditioning (#200) is separate.
