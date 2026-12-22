# feat: stopping events in ODE.SOLVE, and ODE.BVP (#78)

Two parts, each revertable on its own, so two PRs: events first (it reuses ODE.SOLVE's dense output), then
ODE.BVP.

## Part 1 — events in ODE.SOLVE

`ODE.SOLVE(lambda, t_span, y0, [t_eval], [method], [rtol], [atol], [event], [terminal], [direction])`

- `event`: a LAMBDA(t, y) answering one number; its zero is the event.
- `terminal` (default TRUE): the integration stops at the first event and the answer ends with the event's
  row (t, y). FALSE records every event over the span instead: the answer is one row per event, #N/A when
  there is none.
- `direction` (default 0): only rising (>0) or falling (<0) zeros count, by sign.
- As scipy's solve_ivp: g is checked at each accepted step's end (find_active_events), the event time is
  found by brentq (xtol = rtol = 4ε) on the step's dense output, y there from the same interpolant.
- One deliberate difference: with t_eval and a terminal event scipy's rows stop at the last t_eval at or
  before the event; ODE.SOLVE appends the event's own row, so the stopping time is always visible.
- Without an event every answer is unchanged: proved by running main's solveOde beside the new one over
  generated problems.
- Pure rules stay in ode-math.ts; the root reuses brent-math.ts's brentRoot.
- Ground truth: `tests/tools/generate_ode_event_reference.py` (solve_ivp events, terminal, direction).

## Part 2 — ODE.BVP

`ODE.BVP(lambda, bc, x_mesh, y_guess, [tolerance])`

- scipy's solve_bvp ported: 4th-order collocation (Lobatto IIIA), damped Newton on the collocation and
  boundary residuals with a finite-difference Jacobian, RMS residual estimate on the cubic spline, mesh
  refinement. No unknown parameters.
- Answers the solution at the given mesh (the spline at x_mesh), a row per x: x then each component.
- y_guess: a number (every component, the component count is the smallest the LAMBDA answers for), a row
  (one value per component), or one row per mesh point.
- #NUM! when it does not converge within the mesh budget, the Jacobian is singular, or the mesh is not
  strictly increasing.
- Ground truth: `tests/tools/generate_ode_bvp_reference.py` (solve_bvp), compared to its tolerance.
