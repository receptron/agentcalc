# fix: TAYLOR bounds a power whose exponent varies where a later factor lifts a lost coefficient (part of #737)

## Problem

A power whose exponent varies is still read as exact: `1E300*(1+1E-200*x)^(2+x)` to order 3 answers 0 at x³, where the
true coefficient is about 1.5E−100.

## Design (Codex consultation on #737, posted there)

- f^g = f^m·EXP((g − m)·LN f), with m = g₀. P = f^m comes from `viewPowerSeries`, #861's view-quality Miller recurrence
  with its certified start. LN f, E = (g − m)·LN f and Q = EXP E come from the existing interleaved bounded recurrence
  (`factoredTerms`), which is otherwise unchanged, so root recovery reads exactly what it did.
- H = P·Q. Where Q has no term past its start yet (every Q₁ … Q_k an exact 0), H_k is P_k itself, so an exact one stays
  exact (`unitProduct`).
- The route applies to a varying base starting above 0, a varying exponent and finite coefficients, for any finite m.
  A constant base, a base not above 0 and a non-finite coefficient have no route, and the plain answer stands. A route
  that bounds nothing fails closed, as POWER does.
- The rule has its own name, `VARYING_POWER`, and is read only in a ninth generation. Earlier generations read a power
  whose exponent varies as unrouted, as before, so every refusal they make stays. `viewRuleName` picks the rule for a
  power once its arguments are read.
- `isExactZero` moves to `rangeKeptRecurrence.ts` so both files share it.
- Out of scope: a call's own internal underflow (#852), nested arguments, and the root's recovery paths.

## Tests

In `tests/engine/test_taylorVaryingPowerView.ts` (the generations in `test_taylorFunctionUnderflow.ts`):

- Codex's cases: refusals for whole, non-whole and large m, a base just above 0, and either syntax. Keeps: an exact
  start and an exact derivative, and the cancellations of equal calls. The root's own recovery is unchanged.
- A refusal the earlier readings make stays.
- A kept subnormal whose bound comes from Q₂, and a fail-closed refusal where the route bounds nothing.
- `viewRuleName`; `boundedVariablePower`'s nulls; P's coefficients carried exactly.
- The generations.

## A bound that proves a coefficient exactly 0

A nonzero plain coefficient below the normal doubles whose bound is exactly 0 is a rounding residue, not a lost 0, so the view refuses it rather than keep it as exact. `f^(1+x³)` for `f = 1 + a·x` has an x³ that is exactly 0, while the plain route leaves a subnormal residue there. The rule sits in `standsAsExact`, which every routed family shares; the earlier families' generator seeds give the same answers with it.
