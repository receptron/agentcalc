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
- One rank decision (`slsqp-rank-math.ts`, pure): before each subproblem, over equalities, inequalities and the box
  sides x rests on, with coordinates the box fixes removed first. Exact rows are always kept (QUADPROG judges their
  dependence). A differenced row may be left out only where it says nothing the kept rows do not: its gradient is
  noise beside its value, or a combination of kept rows (equalities free, inequalities and box sides with weights
  ≥ 0) whose values imply its own. The tolerance is a forward difference's error with room (`DIFFERENCE_SHARE`
  against the larger of the row's length and its value); value agreement uses the search's own feasibility level
  plus the weights' uncertainty. Equalities are judged first, then inequalities, the tightest first.
- Left-out rows get multiplier 0. Where every missed row is left out (a zero slope at a bound, differenced
  one-sidedly), the iteration goes to restoration as a wholly relaxed one does, and where restoration cannot move,
  the subproblem's step is taken if it lowers the miss. With no LAMBDA rows no row is ever left out, so the linear
  path is unchanged.

## Verification

- `tests/tools/generate_minimize_nonlinear_reference.py` → `fixtures/minimize-nonlinear-reference.json` (scipy
  1.18.1): the issue's three cases, the earlier LAMBDA cases, and twins whose differences round apart, where scipy
  stops on a false minimum and the reference is scipy on the same problem without the redundant row.
- `tests/engine/test_slsqpRank.ts`: the decision both ways (left out / kept) and on abnormal rows.
- Differential: MINIMIZE/MAXIMIZE formulas and `constrainedMinimum` without LAMBDA constraints, old against new over
  generated programs, must agree exactly.
