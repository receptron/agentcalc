# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for ODE.SOLVE, from scipy.integrate.solve_ivp 1.18.1 (RK45 and DOP853).

Writes tests/engine/fixtures/ode-reference.json, which tests/engine/test_ode.ts compares the engine against.
Each case is a formula and solve_ivp's answer to the same problem: the rows t, y₁, …, yₙ at t_eval (or at
every step solve_ivp takes, when the formula gives no t_eval), or `rows: null` where solve_ivp fails
(success False). The engine runs the same tableaux and step-size controller, so its steps and values must
agree with scipy's far inside the tolerances. Each formula's LAMBDA is the same function as the Python one
beside it; y reaches the LAMBDA as one row.
Regenerate with:  uv run tests/tools/generate_ode_reference.py
"""

import json
import math
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "ode-reference.json"

SWAP = "HSTACK(INDEX(y, 2), -INDEX(y, 1))"
LOTKA = "HSTACK(1.5*INDEX(y, 1) - INDEX(y, 1)*INDEX(y, 2), -3*INDEX(y, 2) + INDEX(y, 1)*INDEX(y, 2))"
SIR = "LET(s, INDEX(y, 1), i, INDEX(y, 2), HSTACK(-0.3*s*i, 0.3*s*i - 0.1*i, 0.1*i))"
VAN_DER_POL = "HSTACK(INDEX(y, 2), (1 - INDEX(y, 1)^2)*INDEX(y, 2) - INDEX(y, 1))"

# (LAMBDA body over t and y, Python f(t, y), t_span, y0, t_eval or None, method, rtol, atol); a tolerance of
# None is left out of the formula.
CASES = [
    ("-0.5*y", lambda t, y: -0.5 * y, (0, 10), [2], list(range(11)), "RK45", None, None),
    ("-0.5*y", lambda t, y: -0.5 * y, (0, 10), [2], None, "RK45", None, None),
    ("-0.5*y", lambda t, y: -0.5 * y, (0, 10), [2], None, "DOP853", None, None),
    ("-0.5*y", lambda t, y: -0.5 * y, (10, 0), [2], [10, 7.5, 5, 2.5, 0], "RK45", 1e-8, 1e-10),
    (SWAP, lambda t, y: [y[1], -y[0]], (0, 2 * math.pi), [1, 0], [0, 1, 2, 3, 4, 5, 6], "DOP853", 1e-10, 1e-12),
    (SWAP, lambda t, y: [y[1], -y[0]], (0, 2 * math.pi), [1, 0], None, "RK45", 1e-6, 1e-9),
    (LOTKA, lambda t, y: [1.5 * y[0] - y[0] * y[1], -3 * y[1] + y[0] * y[1]], (0, 15), [10, 5], [0, 2.5, 5, 7.5, 10, 12.5, 15], "RK45", None, None),
    (LOTKA, lambda t, y: [1.5 * y[0] - y[0] * y[1], -3 * y[1] + y[0] * y[1]], (0, 15), [10, 5], [0, 2.5, 5, 7.5, 10, 12.5, 15], "DOP853", 1e-9, 1e-9),
    (SIR, lambda t, y: [-0.3 * y[0] * y[1], 0.3 * y[0] * y[1] - 0.1 * y[1], 0.1 * y[1]], (0, 100), [0.99, 0.01, 0], [0, 25, 50, 75, 100], "RK45", 1e-6, 1e-9),
    ("COS(t)*y", lambda t, y: np.cos(t) * y, (0, 5), [1], [0, 0.5, 1.5, 3, 5], "RK45", 1e-7, 1e-10),
    ("0.8*y*(1 - y/50)", lambda t, y: 0.8 * y * (1 - y / 50), (0, 20), [2], [0, 5, 10, 15, 20], "DOP853", None, None),
    (VAN_DER_POL, lambda t, y: [y[1], (1 - y[0] ** 2) * y[1] - y[0]], (0, 10), [2, 0], [0, 2, 4, 6, 8, 10], "RK45", 1e-6, 1e-8),
    (VAN_DER_POL, lambda t, y: [y[1], (1 - y[0] ** 2) * y[1] - y[0]], (0, 10), [2, 0], None, "DOP853", None, None),
    ("y^2", lambda t, y: y**2, (0, 2), [1], None, "RK45", None, None),
    ("0*y", lambda t, y: 0 * y, (0, 3), [4], None, "RK45", None, None),
]


def written(values):
    return "{" + ";".join(repr(v) for v in values) + "}"


def formula_of(body, span, y0, t_eval, method, rtol, atol):
    y0_text = repr(y0[0]) if len(y0) == 1 else "{" + ", ".join(repr(v) for v in y0) + "}"
    parts = [f"LAMBDA(t, y, {body})", "{" + ", ".join(repr(v) for v in span) + "}", y0_text, written(t_eval) if t_eval else "", f'"{method}"']
    parts += [repr(rtol) if rtol else "", repr(atol) if atol else ""]
    while parts[-1] == "":
        parts.pop()
    return "=ODE.SOLVE(" + ", ".join(parts) + ")"


def case(body, f, span, y0, t_eval, method, rtol, atol):
    options = {key: value for key, value in (("rtol", rtol), ("atol", atol)) if value}
    solution = solve_ivp(lambda t, y: np.asarray(f(t, y), dtype=float), span, np.asarray(y0, dtype=float), method=method, t_eval=t_eval, **options)
    rows = [[float(t), *map(float, solution.y[:, index])] for index, t in enumerate(solution.t)] if solution.success else None
    return {"formula": formula_of(body, span, y0, t_eval, method, rtol, atol), "rows": rows, "rtol": rtol or 1e-3, "nfev": int(solution.nfev)}


OUT.write_text(json.dumps({"cases": [case(*row) for row in CASES]}, indent=1, allow_nan=False) + "\n")
print(f"wrote {len(CASES)} cases to {OUT}")
