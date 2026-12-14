# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients of TANH(polynomial) at 0, for TAYLOR, from the exact recurrence in mpmath 1.3.0.

Writes tests/engine/fixtures/tanh-series-reference.json, which tests/engine/test_tanhSeriesReference.ts compares
the engine against. Each case is a polynomial a(x) whose coefficients are written with 15 significant digits (so
the formula's literals are read exactly as here), and for every coefficient t_k of tanh(a(x)):
- "value": t_k rounded to a double (0 below the subnormal range), or null when |t_k| is past double range, in
  which case the engine's cell is #NUM!;
- "scale": the same recurrence run on absolute values, |a_j| and |t_i|, the size of the terms t_k is a sum of.
  The test allows an error relative to it, so a coefficient that is a cancellation of far larger terms is held
  only to the rounding of those terms.
The recurrence: t′ = (1 − t²)·a′, so t_k = Σ_{j=1..k} (j/k)·a_j·u_{k−j}, u_0 = 1 − t_0², u_m = −Σ_{i=0..m} t_i·t_{m−i},
run at 2500 digits, enough for sech² of a start up to 1000 (e^−2000).

Regenerate with:  uv run tests/tools/generate_tanh_series_reference.py && yarn prettier --write tests/engine/fixtures/tanh-series-reference.json
"""

import json
import random
from pathlib import Path

import mpmath

mpmath.mp.dps = 2500
SEED = 20261214
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "tanh-series-reference.json"
LARGEST = mpmath.mpf("1.7976931348623157e308")


def typed(value):
    """The double a 15-significant-digit literal reads as."""
    return float(f"{value:.14e}")


def series(a, absolute):
    n = len(a)
    coefficients = [mpmath.mpf(c) for c in a]
    if absolute:
        coefficients = [abs(c) for c in coefficients]
    start = mpmath.tanh(mpmath.mpf(a[0]))
    t = [abs(start) if absolute else start]
    slope = 1 - start**2
    for k in range(1, n):
        def u(m):
            if m == 0:
                return slope
            total = sum(t[i] * t[m - i] for i in range(m + 1))
            return total if absolute else -total
        t.append(sum(mpmath.mpf(j) / k * coefficients[j] * u(k - j) for j in range(1, k + 1)))
    return t


def as_double(value):
    return None if abs(value) > LARGEST else float(value)


def formula_body(a):
    parts = []
    for j, c in enumerate(a):
        if c == 0:
            continue
        text = f"{abs(c):.14e}".replace("e", "E")
        term = text if j == 0 else (f"{text}*x" if j == 1 else f"{text}*x^{j}")
        parts.append(("-" if c < 0 else ("+" if parts else "")) + term)
    return "".join(parts) if parts else "0"


def magnitude(rng, low, high):
    return 10 ** rng.uniform(low, high)


def edge_cases():
    starts = [0, 0.3, 5, 20, 355, 400, 711, 800, 1000]
    slopes = [1, 1e9, 1e180, 1e300]
    cases = [[s * sign, slope, 0, 0] for s in starts for sign in (1, -1) for slope in slopes if not (s == 0 and sign < 0)]
    cases += [[0] + [1] + [0] * 9, [374.6421398431994, 8618953.52931072], [1, 5e-324, 1e300, 0]]
    cases += [[400, 0, 1e300, 1e100, 0, 0], [350, 1e-30, 1e300, 0], [20, 1, 1], [5, 1, 1], [0, 0, 1e200, 0, 0, 0]]
    return cases


def random_cases(rng, count):
    def one():
        order = rng.choice([1, 2, 3, 5, 8, 12, 20])
        start = rng.choice([-1, 1]) * rng.choice([0, magnitude(rng, -3, 0), magnitude(rng, 0, 1.5), magnitude(rng, 2.4, 3)])
        rest = [0 if rng.random() < 0.3 else rng.choice([-1, 1]) * magnitude(rng, rng.choice([-30, -3, 0]), rng.choice([1, 10, 100, 300])) for _ in range(order)]
        return [start] + rest
    return [one() for _ in range(count)]


def case(a):
    a = [typed(c) for c in a]
    exact, scale = series(a, False), series(a, True)
    return {
        "formula": f"=TAYLOR(LAMBDA(x, TANH({formula_body(a)})), 0, {len(a) - 1})",
        "coefficients": [{"value": as_double(v), "scale": float(min(s, LARGEST))} for v, s in zip(exact, scale)],
    }


def main():
    rng = random.Random(SEED)
    cases = [case(a) for a in edge_cases() + random_cases(rng, 120)]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"{len(cases)} cases -> {OUT}")


if __name__ == "__main__":
    main()
