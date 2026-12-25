# PANELOLS with effects: exact scores (part of #595)

## Problem

`PANELOLS` with entity effects, time effects or both formed its robust and clustered sandwiches in doubles from the
demeaned data. Demeaning rounds each value on its own, so a cluster whose scores cancel but for a small part answers
rounding noise instead of the small part (#525 for the fits without effects). An exact refit of the demeaned doubles
is not the panel's fit, so the exact scores of #551 were not used.

## Approach

Agreed with Codex on #595: take the effects out of the data as given, exactly.

- One effect (`oneWayInputs`): each column and y read as whole numbers, centred as nᵍ·x − Σᵍx (nᵍ the group's size),
  which is nᵍ times the within value. Weights (L/nᵍ)², L the sizes' least common multiple, make XᵀWX = L²·X̃ᵀX̃ and
  each weighted row times its refitted residual L²·x̃ẽ, so L² cancels. The budget reads the centred widths and the
  weights' before any weight is formed.
- Both effects (`twoWayInputs`): y refitted on the regressors beside every entity indicator and each period
  indicator but the first of each connected part of the panel (a part's period indicators sum to its entities'),
  whose residuals are the within ones (Frisch–Waugh–Lovell); only the regressors' rows of the adjugate are kept. The
  budget is checked at the most indicators a panel can have before any indicator is formed.
- A new `ScoreSource` kind, `exact`, lets the caller form the inputs itself; `PANELOLS` passes it where an effect is
  taken out. `isExactAffordable` is split so the estimate can be read from widths alone (`isExactWorkAffordable`),
  and `refittedResiduals` from a response already read as whole numbers (`refittedWhole`).
- Cluster and HAC sums run over the design rows' full width, which is the kept columns' for every other source and
  includes the indicators for both effects.
- The degrees of freedom (entities + periods − 1 with both) and the nested-cluster rule stay linearmodels'.

## Verification

- The reference generator adds panel cases (entity, time, both, and both on a panel in two parts), projected off the
  effects' indicators in exact rationals with linearmodels' debiased scales. Every clustered case is red with the
  doubles' source.
- Old and new `exactScoreInputs`, `isExactAffordable` and `refittedResiduals` compared over generated inputs: identical.
- `effectsInputs` answers in the regressors' coordinates for each kind of effect, and null with no effect or past
  the budget.

## Left in #595

`IV2SLS`, and the documentation of designs past the budget.
