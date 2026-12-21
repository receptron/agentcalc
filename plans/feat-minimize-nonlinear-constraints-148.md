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
  exactly zero, or small beside its value and a one-sided second-order difference of its LAMBDA along it
  (on the side the forward difference probed, the other where the box leaves no room, over a distance set by the
  coordinates it moves; never central, whose samples cancel across a kink) is within a few times that difference's own rounding of zero. No measurement
  (the box, the budget, an error) keeps the row. Every other row is kept, exact or not.
  The rule assumes g is smooth over the span its measurement covers, as scipy's single forward probe does.
  Non-smooth rows are a documented limit, not something more probes chase: probes of mixed sign across
  coordinates, a forward probe that failed and was retried backward, or a feature narrower than the measurement's
  step can make a real slope read as flat, and the search may stop at a worse local minimum or answer `#NUM!`.
  Leaving a flat row out also lets f choose the local minimum. Where scipy keeps a row whose differenced slope is
  truncation only, its large multiplier can carry it to another local minimum, lower or higher. No rule matches
  scipy on both shapes: keeping such rows loses the reference cases where scipy's answer follows f.
- Scope narrowed to part of #148: the issue's rank decision over twin rows (a differenced row implied by kept rows)
  was tried over two review rounds and failed both ways — dropping real rows with small slopes (a silent wrong
  answer) and keeping twins whose differences disagree beyond any fixed tolerance. Kept twins can stop on a false
  minimum. Where their rounding differs scipy often stops too, but not always: a LAMBDA twin of an exact linear row,
  or two LAMBDA rows meeting along a line, can stop where scipy goes on. Documented as a limit; leaving twins out stays open on #148.
- Left-out rows get multiplier 0. Where a missed row is left out, the subproblem's step, which follows f where
  restoration would follow a left-out row's rounding, is searched on the penalty as any step is (scipy searches it
  so too), B updated after it; restoration takes over only once such a step settles short of the rows (Kraft's
  |Δf| or ‖s‖ test on that step itself, not on an earlier ordinary one). Once such a step meets the rows, only Kraft's
  stationarity test can end the search there: the step was sized by f alone. Where restoration and f's step undo each
  other short of the rows, the search ends unconverged (`#NUM!`) rather than `#N/A`: a documented limit, not a
  cycle filter. Earlier rounds took that step only where the miss fell, which took a full step onto a maximum
  of f and refused a step whose miss rounded unchanged, both where scipy succeeds; the ordinary search is the rule
  that settles both. The first state from which that step is taken is kept for the whole search: when restoration
  later dead-ends or reaches the rows only where f fails, restoration from there is tried once, never re-armed (and
  brought back, among halvings of its way, to the point nearest that state that still meets the rows), and
  past that the failure is the answer. An error on an ordinary step is the answer as elsewhere and does not use the
  retry. With no LAMBDA rows no row is ever left out, so previously valid calls without LAMBDA rows are unchanged
  (the arity grows by g_ub and g_eq, so a call with blank trailing slots past the former last argument, formerly
  `#ERROR!`, is now accepted).

## Verification

- `tests/tools/generate_minimize_nonlinear_reference.py` → `fixtures/minimize-nonlinear-reference.json` (scipy
  1.18.1): the issue's three cases, the earlier LAMBDA cases, rows with small slopes of their own, rows with no
  slope at the start, and twins whose differences round apart, where the engine stops where scipy stops.
- `tests/engine/test_slsqpFlatRows.ts`: the rule both ways (left out / kept) and on abnormal rows.
- Differential: MINIMIZE/MAXIMIZE formulas and `constrainedMinimum` without LAMBDA constraints, old against new over
  generated programs, must agree exactly.
