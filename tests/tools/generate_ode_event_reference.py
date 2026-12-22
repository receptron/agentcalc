# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for ODE.SOLVE's events, from scipy.integrate.solve_ivp 1.18.1 with events=.

Writes tests/engine/fixtures/ode-event-reference.json, which tests/engine/test_odeEvents.ts compares the engine
against. Each case is a formula and what solve_ivp answers for the same problem with one event:
- terminal: the rows t, y₁, …, yₙ (sol.t, sol.y), which stop at the event, then the event's own row
  (t_events, y_events) when t_eval is given and does not already end there (ODE.SOLVE always ends on it);
- not terminal: the rows t_events, y_events, or `rows: null` when there is none (ODE.SOLVE answers #N/A).
Each formula's LAMBDAs are the same functions as the Python ones beside them; y reaches a LAMBDA as one row.
Regenerate with:  uv run tests/tools/generate_ode_event_reference.py && yarn prettier --write tests/engine/fixtures/ode-event-reference.json
"""

import json
import math
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "ode-event-reference.json"

SWAP = "HSTACK(INDEX(y, 2), -INDEX(y, 1))"
CANNON = "HSTACK(INDEX(y, 2), -9.81)"
TANK = "-0.5*SQRT(MAX(y, 0))"
# A leaking tank: on the plain tank DOP853's early error norms are so small that roundoff moves its step sizes.
LEAKY = "-0.5*SQRT(MAX(y, 0)) - 0.1*y"
LOTKA = "HSTACK(1.5*INDEX(y, 1) - INDEX(y, 1)*INDEX(y, 2), -3*INDEX(y, 2) + INDEX(y, 1)*INDEX(y, 2))"


def swap(t, y):
    return [y[1], -y[0]]


def cannon(t, y):
    return [y[1], -9.81]


def tank(t, y):
    return [-0.5 * math.sqrt(max(y[0], 0))]


def leaky(t, y):
    return [-0.5 * math.sqrt(max(y[0], 0)) - 0.1 * y[0]]


def lotka(t, y):
    return [1.5 * y[0] - y[0] * y[1], -3 * y[1] + y[0] * y[1]]


# (body, f, event body, g, t_span, y0, t_eval or None, method, rtol, atol, terminal, direction); a tolerance of
# None is left out of the formula.
CASES = [
    (CANNON, cannon, "INDEX(y, 1)", lambda t, y: y[0], (0, 100), [0, 10], None, "RK45", None, None, True, -1),
    (CANNON, cannon, "INDEX(y, 1)", lambda t, y: y[0], (0, 100), [0, 10], [0, 0.5, 1, 1.5, 2, 2.5], "RK45", 1e-8, 1e-10, True, -1),
    (CANNON, cannon, "INDEX(y, 2)", lambda t, y: y[1], (0, 5), [0, 10], None, "DOP853", None, None, True, 0),
    (TANK, tank, "y - 0.5", lambda t, y: y[0] - 0.5, (0, 50), [4], list(range(0, 51, 5)), "RK45", 1e-6, 1e-9, True, 0),
    (LEAKY, leaky, "y - 0.5", lambda t, y: y[0] - 0.5, (0, 50), [4], None, "DOP853", None, None, True, 0),
    (SWAP, swap, "INDEX(y, 1)", lambda t, y: y[0], (0, 20), [1, 0], None, "RK45", 1e-8, 1e-10, False, 0),
    (SWAP, swap, "INDEX(y, 1)", lambda t, y: y[0], (0, 20), [1, 0], None, "DOP853", 1e-10, 1e-12, False, 1),
    (SWAP, swap, "INDEX(y, 1)", lambda t, y: y[0], (0, 20), [1, 0], [0, 5, 10, 15, 20], "RK45", None, None, False, -1),
    (SWAP, swap, "INDEX(y, 1) - 2", lambda t, y: y[0] - 2, (0, 20), [1, 0], None, "RK45", None, None, False, 0),
    (SWAP, swap, "INDEX(y, 2) - 0.5", lambda t, y: y[1] - 0.5, (10, 0), [1, 0], None, "RK45", 1e-8, 1e-10, True, 0),
    (LOTKA, lotka, "INDEX(y, 2) - 8", lambda t, y: y[1] - 8, (0, 15), [10, 5], None, "DOP853", 1e-9, 1e-9, False, 0),
    ("1", lambda t, y: [1], "t - 3", lambda t, y: t - 3, (5, 0), [0], [5, 4, 2], "RK45", None, None, True, -1),
    ("1", lambda t, y: [1], "t - 3", lambda t, y: t - 3, (5, 0), [0], [5, 4, 2], "RK45", None, None, True, 1),
    ("-0.5*y", lambda t, y: [-0.5 * y[0]], "t - 3", lambda t, y: t - 3, (0, 10), [2], [0, 1, 2, 3, 4, 5], "RK45", None, None, True, 0),
]


def written(values):
    return "{" + ";".join(repr(v) for v in values) + "}"


def formula_of(body, event_body, span, y0, t_eval, method, rtol, atol, terminal, direction):
    y0_text = repr(y0[0]) if len(y0) == 1 else "{" + ", ".join(repr(v) for v in y0) + "}"
    parts = [f"LAMBDA(t, y, {body})", "{" + ", ".join(repr(v) for v in span) + "}", y0_text, written(t_eval) if t_eval else "", f'"{method}"']
    parts += [repr(rtol) if rtol else "", repr(atol) if atol else "", f"LAMBDA(t, y, {event_body})", "TRUE" if terminal else "FALSE", repr(direction)]
    return "=ODE.SOLVE(" + ", ".join(parts) + ")"


def rows_of(ts, ys):
    return [[float(t), *map(float, y)] for t, y in zip(ts, ys)]


def answer(solution, t_eval, terminal):
    events = rows_of(solution.t_events[0], solution.y_events[0])
    if not terminal:
        return events or None
    rows = rows_of(solution.t, solution.y.T) if len(solution.t) else []
    ends_elsewhere = t_eval is not None and events and (not rows or rows[-1][0] != events[0][0])
    return rows + events[:1] if ends_elsewhere else rows


def case(body, f, event_body, g, span, y0, t_eval, method, rtol, atol, terminal, direction):
    def event(t, y):
        return g(t, y)

    event.terminal = terminal
    event.direction = direction
    options = {key: value for key, value in (("rtol", rtol), ("atol", atol)) if value}
    solution = solve_ivp(
        lambda t, y: np.asarray(f(t, y), dtype=float), span, np.asarray(y0, dtype=float), method=method, t_eval=t_eval, events=event, **options
    )
    assert solution.success
    rows = answer(solution, t_eval, terminal)
    formula = formula_of(body, event_body, span, y0, t_eval, method, rtol, atol, terminal, direction)
    return {"formula": formula, "rows": rows, "rtol": rtol or 1e-3}


OUT.write_text(json.dumps({"cases": [case(*row) for row in CASES]}, indent=1, allow_nan=False) + "\n")
print(f"wrote {len(CASES)} cases to {OUT}")
