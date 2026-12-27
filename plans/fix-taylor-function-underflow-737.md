# Fix: a function's coefficient below the doubles lifted by a later factor (#737, first part)

## Problem

#618's guard (`rangeGuard`, taylor-mode.ts) reads a function call's coefficients through `plainView`, trusted and taken
as exact. A function rightly answers 0, or a subnormal with few digits, for a coefficient below the normal doubles; a
later large factor lifted that value as if exact (`1E300*EXP(-800+x)` answered 0 where the true coefficient is a normal
double).

## Approach (settled with Codex: option C, keep-or-refuse)

- `taylor-function-bounds.ts` (pure): `functionView` gives EXP, LN, SIN, COS, SINH and COSH a view built from the
  rule's own scaled recurrence with bounds (`boundedExpSeries`, `boundedLnSeries`, `boundedSineCosine`, on the existing
  `expTerms`, `lnTerms`, `sineCosineTerms` and the now exported `boundedRecurrence`).
- A coefficient that is 0 or below the normal doubles is carried by its bound where the bound shows a loss: it lies
  wholly below the normal doubles, or it excludes 0 (a loss a later term lifted, as through SIN's cosine partner). #618's
  `rangeKeptOperation` then keeps the consumer's plain answer within the bound or refuses it (#NUM!).
- It stands as exact where the bound is an exact 0 (a structural zero, such as SIN's even coefficients at 0), holds 0 at
  normal sizes (the recurrence's own rounding of a cancellation, as `EXP(LN(3+x^2))` at x³, left as on main), or bounds
  nothing (past the route's exponent range, below any value a lift by doubles brings back). The second follow-up C-bis
  with Codex settled this rule after the strict one (trust only an exact 0) refused such cancellations.
- Known limits of the rule: an exact cancellation whose bound lies wholly below the normal doubles is still carried (so
  a large lift of it is refused), and a real underflow hidden inside a normal-sized cancellation bound stands as on main.
- `rangeGuard` reads every node twice: once as on main (every call's coefficients exact) and once with the call views,
  each reading keeping its own views downstream. A node either reading refuses is refused, so every answer is main's plain
  series or #NUM!, and every refusal main made stays.
- A quotient taints every coefficient from its first tainted operand index on (#618's carriedRecurrence), so a function's
  lost coefficient can refuse an independent coefficient a normal-sized cancellation formed. That is #618's quotient, left
  to #802, as is the same prefix taint in whole powers (`(1+x^2-0.5*x^4+SIN(2^-1023*x^3))^2` at order 4) and in
  ordinary products, whose allowance grows past the trust limit over two factors (`SIN(2^-1023*x+x^2)*2*3-6*x^2`).
- A carried bound is carried however small, since a quotient's steps or a chain of factors can lift it from any depth.
  Where a product or whole power of it leaves the exponent range the bounded steps take in, the consumer refuses
  (`EXP(-400000+x)^4`, `(EXP(-800+x)^64)^64`): conservative, as those true coefficients round to 0. Only a call whose
  route bounds nothing at all (its start already past that range) stands as on main.
- A consumer's near cancellation against a lost coefficient is refused, whether by an equal call
  (`EXP(-709+x)-EXP(-709+x)`) or by a normal operand (`2^-1022-SIN(2^-1022-2^-1042+x)`, which loses main's correct
  nonzero answer): the call's bound carries its route's allowance and no correlation. Conservative, pinned by tests.
- A coefficient the function's own recurrence nearly cancelled below the normal doubles (x² of
  `EXP(2^-500*x-(2^-1001-2^-1040)*x^2)`) carries a radius too wide to vouch for it, so any consumer, `+0` included,
  refuses it, though main's answer is exact there. Conservative, pinned by a test.
- A carried relative bound that repeated whole powers widen past the trust limit is refused even where the centre stays
  exact (`((SIN(2^-1023)*2^1023)^64)^64`, main's `[1, 0]`). Conservative, pinned by a test.
- A newly refused node follows main's error order: a refused IF condition makes the IF an error, and a comparison then
  answers its leftmost error, so `A1=IF(1E300*EXP(-800+x)+1,…)` with text in A1 is `#VALUE!` where main answered `#NUM!`,
  as main itself answers for `A1=IF(1E300*(1E-200*1E-200*x)+1,…)`. An error stays an error; pinned by a test.
- Normal coefficients formed from a poor subnormal start (`1*EXP(-745+1E300*x)`) are not checked here: they stand as on
  main and stay with #737.
- Every other coefficient stays exact, as before. The view is worked only when a coefficient may have been lost.
- EXP's view is null where its start is past the exact reduction, so no unsupported start reads as an exact 0.

## Left for later parts of #737

TAN, COT, SEC, CSC, LOG, LOG10, SQRT and constant powers, variable powers, TANH and the inverse functions; a call whose
argument itself carries a lost coefficient (the scaled terms read the argument's coefficients as exact); recovering the
lifted value instead of refusing it; tracking underflow through each recurrence's dependencies, which would remove
the known limits above.

## Tests

`tests/engine/test_taylorFunctionUnderflow.ts`: the issue's four formulas and their mirrored forms answer #NUM!; a lifted
subnormal is refused; structural zeros of SIN, COS, SINH, COSH, EXP and LN of a constant stay exact through several
orders; zeros from a cancellation stand; a loss lifted into a bound that excludes 0 is refused; a coefficient past the
route's range stands; a lift the bound vouches for stands; `functionView`'s cases in both directions.
