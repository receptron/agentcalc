# feat: nonlinear (LAMBDA) constraints in MINIMIZE and MAXIMIZE (#148)

## Goal

g_ub and g_eq after b_eq: LAMBDAs of x for g_ub(x) ≤ 0 and g_eq(x) = 0, as the rest of
receptron/GUIChatPluginSpreadsheet#1727. #143 shipped linear rows only, because filters around the QP kept failing on
differenced rows that are nearly dependent or nearly zero.

## Design

- Readers (`minimize-constraint-args.ts`): restored from the #143 branch history — a LAMBDA's numbers in reading order,
  its own error, or "not numbers" (`#VALUE!`); the count fixed at the start.
- Search (`slsqp-math.ts`): LAMBDA values follow the linear rows; their Jacobian is scipy's forward differences
  (`forwardJacobian`, the same step as f's gradient). f's error at the start comes first; a constraint's error at the
  start is the answer, later it rejects the point (never taken, not even as Kraft's last trial). Every LAMBDA call
  counts against the budget.
- One flat-row rule (`slsqp-flat-rows-math.ts`, pure): a differenced row is left out of the subproblem only where it
  has no slope a measurement can detect. Its gradient over the free coordinates (the box's fixed ones zeroed) is
  exactly zero, or small beside its value and a second-order difference of its LAMBDA along it (central, or
  one-sided two steps in at a bound) is within a few times that difference's own rounding of zero. No measurement
  (the box, the budget, an error) keeps the row. Every other row is kept, exact or not.
- Scope narrowed to part of #148: the issue's rank decision over twin rows (a differenced row implied by kept rows)
  was tried over two review rounds and failed both ways — dropping real rows with small slopes (a silent wrong
  answer) and keeping twins whose differences disagree beyond any fixed tolerance. Kept twins can stop on a false
  minimum; where their rounding differs scipy stops too, but a LAMBDA twin of an exact linear row can stop where
  scipy, which rounds both alike, does not. Documented as a limit; leaving twins out stays open on #148.
- Left-out rows get multiplier 0. Where every missed row is left out, or some are and the relaxation is complete,
  the subproblem's step is tried first: it follows f, where restoration would follow a left-out row's rounding. It
  is taken if any share of it lowers the miss at all (its linearisations do not aim at the miss, so Armijo's share
  is not asked), and B takes the same damped BFGS update as after an ordinary step; else restoration; the first failure is the answer only when both fail. The first point
  where that step is taken is kept for the whole search: when this fallback later dead-ends or reaches the rows
  only where f fails, restoration from there is tried once, never re-armed, and past that the failure is the
  answer. An error on an ordinary step is the answer as elsewhere and does not use the retry. With no LAMBDA rows no row
  is ever left out, so the linear path is unchanged. Where the miss rounds unchanged along the whole step, the
  answer is `#N/A` even where scipy, which takes f's step without asking the miss to fall, succeeds (`1-p^6` from 0):
  a documented limit.

## Verification

- `tests/tools/generate_minimize_nonlinear_reference.py` → `fixtures/minimize-nonlinear-reference.json` (scipy
  1.18.1): the issue's three cases, the earlier LAMBDA cases, rows with small slopes of their own, rows with no
  slope at the start, and twins whose differences round apart, where the engine stops where scipy stops.
- `tests/engine/test_slsqpFlatRows.ts`: the rule both ways (left out / kept) and on abnormal rows.
- Differential: MINIMIZE/MAXIMIZE formulas and `constrainedMinimum` without LAMBDA constraints, old against new over
  generated programs, must agree exactly.
