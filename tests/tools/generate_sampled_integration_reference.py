# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""SIMPSON, CUMTRAPZ and INTEGRATE2 against scipy.integrate: writes
tests/engine/fixtures/sampled-integration-reference.json.

Run: uv run tests/tools/generate_sampled_integration_reference.py

SIMPSON and CUMTRAPZ over generated samples (odd and even counts, even and uneven spacing, repeated
positions); INTEGRATE2 over integrands written both as an Excel LAMBDA body and as the Python function
dblquad calls as f(y, x), with its value and error estimate.
"""

import json
from pathlib import Path

import numpy as np
from scipy import integrate

SEED = 20261212
SAMPLED = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "sampled-integration-reference.json"

# (Excel body over x and y, the same function, inner lower, inner upper); a limit is a number or the
# Excel body and Python function of x.
INF = float("inf")
SURFACES = [
    ("x*y", lambda x, y: x * y, (0, 1), (0, ("x", lambda x: x))),
    ("x*y", lambda x, y: x * y, (0, 1), (0, 1)),
    ("EXP(-(x^2+y^2))", lambda x, y: np.exp(-(x * x + y * y)), (-INF, INF), (-INF, INF)),
    ("SIN(x)*COS(y)", lambda x, y: np.sin(x) * np.cos(y), (0, np.pi / 2), (0, ("x", lambda x: x))),
    ("1/(1+x+y)", lambda x, y: 1 / (1 + x + y), (0, 2), (("x^2", lambda x: x * x), ("2*x+1", lambda x: 2 * x + 1))),
    ("1", lambda x, y: 1.0, (-1, 1), (("-SQRT(1-x^2)", lambda x: -np.sqrt(1 - x * x)), ("SQRT(1-x^2)", lambda x: np.sqrt(1 - x * x)))),
    ("x^2+y^2", lambda x, y: x * x + y * y, (1, 3), (-2, ("LN(x)", lambda x: np.log(x)))),
    ("EXP(-x-y)", lambda x, y: np.exp(-x - y), (0, INF), (0, INF)),
    ("x*EXP(-x*y)", lambda x, y: x * np.exp(-x * y), (0, 1), (0, 5)),
    ("COS(x+y)", lambda x, y: np.cos(x + y), (2, 0), (0, ("x/2", lambda x: x / 2))),
    ("y/(1+x^2)", lambda x, y: y / (1 + x * x), (-3, 3), (0, ("ABS(x)", lambda x: abs(x)))),
]


def written(limit):
    """A limit as the fixture holds it: a number, "inf" / "-inf", or {"excel": the LAMBDA body over x}."""
    if isinstance(limit, tuple):
        return {"excel": limit[0]}
    if abs(limit) == INF:
        return "inf" if limit > 0 else "-inf"
    return float(limit)


def evaluated(limit):
    return limit if isinstance(limit, (int, float)) else limit[1]


def surface_case(body, f, outer, inner):
    value, error = integrate.dblquad(lambda y, x: f(x, y), outer[0], outer[1], evaluated(inner[0]), evaluated(inner[1]))
    return {"function": "INTEGRATE2", "body": body, "outer": [written(v) for v in outer], "inner": [written(v) for v in inner], "value": value, "error": error}


def positions(rng, n):
    kind = rng.choice(["none", "even", "uneven", "repeated"])
    if kind == "none":
        return None
    if kind == "even":
        return (rng.uniform(-5, 5) + rng.uniform(0.1, 2) * np.arange(n)).round(4).tolist()
    steps = rng.uniform(0.05, 2, n).round(3)
    if kind == "repeated" and n > 2:
        steps[rng.integers(1, n)] = 0
    return np.cumsum(steps).round(4).tolist()


def sampled_case(rng):
    n = int(rng.integers(1, 30))
    y = (rng.normal(0, 10, n)).round(4)
    x = positions(rng, n)
    simpson = integrate.simpson(y, x=x) if x is not None else integrate.simpson(y)
    cumulative = integrate.cumulative_trapezoid(y, x=x, initial=0) if x is not None else integrate.cumulative_trapezoid(y, initial=0)
    return {"function": "SAMPLED", "y": y.tolist(), "x": x, "simpson": float(simpson), "cumulative": cumulative.tolist()}


def main():
    rng = np.random.default_rng(SEED)
    cases = [sampled_case(rng) for _ in range(SAMPLED)]
    cases += [surface_case(*surface) for surface in SURFACES]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "numpy": "2.5.2", "seed": SEED, "cases": cases}) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
