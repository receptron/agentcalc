# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.5", "mpmath==1.3.0"]
# ///
"""Reference answers for MVNORM.DIST and MVT.DIST with cumulative TRUE: P(X ≤ x).

- one and two variables: mpmath quadrature at 30 digits. One variable is Φ or the t's distribution function;
  two is ∫ f(s) P(Y ≤ y | X = s) ds over s ≤ x, Y given X = s normal (or, for the t, a t with ν + 1 degrees of
  freedom scaled by √((ν + s²)/(ν + 1))).
- three or more variables: scipy's own Genz integrators, _qmvn and _qmvt (what multivariate_normal.cdf and
  multivariate_t.cdf call), on QMC_POINTS points; each case records scipy's error estimate, three standard errors
  of its randomised batches, and the generator refuses a case whose estimate passes REFERENCE_ERROR_CAP.

The covariance is a random positive definite matrix; the rng is pinned. STRONG_PAIRS adds two-variable cases with
|r| past 0.925, where Genz's bivariate normal switches to its expansion about the singular case. Writes
tests/engine/fixtures/multivariate-cdf-reference.json, which tests/engine/test_multivariateCdfReference.ts compares
the engine against. Regenerate with:  uv run tests/tools/generate_multivariate_cdf_reference.py && yarn format
"""

import json
from pathlib import Path

import mpmath as mp
import numpy as np
from scipy.stats._qmvnt import _qmvn, _qmvt

SEED = 20261222
CASES_PER_SIZE = 12
SIZES = [1, 2, 3, 4, 5, 6, 10]
DFS = [1, 2, 2.5, 3, 5, 7.5, 30]
QMC_POINTS = 4_000_000
REFERENCE_ERROR_CAP = 1e-6
# (h, k, r, df): bounds and correlation of a standard pair, past the expansion's threshold.
STRONG_PAIRS = [(1, 1, 0.95, 3), (-0.5, 0.3, -0.97, 2.5), (0.2, -1.1, 0.999, 7), (2, 1.5, -0.93, 4), (-1.3, -0.8, 0.96, 30)]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "multivariate-cdf-reference.json"
mp.mp.dps = 30


def rounded(array):
    return np.round(np.asarray(array, dtype=float), 2)


def definite(rng, k):
    a = rounded(rng.normal(size=(k, k)))
    return rounded(a @ a.T + np.eye(k) * rng.uniform(0.1, 1.5))


def t_cdf(t, df):
    t, df = mp.mpf(t), mp.mpf(df)
    tail = mp.betainc(df / 2, mp.mpf(1) / 2, 0, df / (df + t * t), regularized=True) / 2
    return tail if t < 0 else 1 - tail


def t_density(t, df):
    t, df = mp.mpf(t), mp.mpf(df)
    return mp.gamma((df + 1) / 2) / (mp.sqrt(df * mp.pi) * mp.gamma(df / 2)) * (1 + t * t / df) ** (-(df + 1) / 2)


def exact(bounds, cov, df):
    """P(X ≤ bounds) for one or two variables, df None for the normal."""
    sd = [mp.sqrt(cov[i][i]) for i in range(len(bounds))]
    z = [mp.mpf(bounds[i]) / sd[i] for i in range(len(bounds))]
    if len(bounds) == 1:
        return mp.ncdf(z[0]) if df is None else t_cdf(z[0], df)
    r = mp.mpf(cov[0][1]) / (sd[0] * sd[1])
    root = mp.sqrt(1 - r * r)
    if df is None:
        inner = lambda s: mp.npdf(s) * mp.ncdf((z[1] - r * s) / root)
    else:
        inner = lambda s: t_density(s, df) * t_cdf((z[1] - r * s) / root * mp.sqrt((df + 1) / (df + s * s)), df + 1)
    return mp.quad(inner, [-mp.inf, min(z[0], 0), z[0]] if z[0] > 0 else [-mp.inf, z[0]])


def lattice(bounds, cov, df, rng):
    """scipy's estimate and its error estimate for three or more variables."""
    low, high = np.full(len(bounds), -np.inf), np.asarray(bounds)
    if df is None:
        value, error, _ = _qmvn(QMC_POINTS, np.asarray(cov), low, high, rng)
    else:
        value, error, _ = _qmvt(QMC_POINTS, df, np.asarray(cov), low, high, rng)
    return float(value), float(error)


def case(rng, k):
    cov = definite(rng, k)
    mean = rounded(rng.normal(size=k))
    point = rounded(mean + rng.normal(size=k) * np.sqrt(np.diag(cov)) * 1.2)
    df = float(rng.choice(DFS))
    bounds = (point - mean).tolist()
    if k <= 2:
        normal, student = float(exact(bounds, cov.tolist(), None)), float(exact(bounds, cov.tolist(), df))
        errors = [0.0, 0.0]
    else:
        (normal, normal_error), (student, student_error) = lattice(bounds, cov, None, rng), lattice(bounds, cov, df, rng)
        errors = [normal_error, student_error]
        if max(errors) > REFERENCE_ERROR_CAP:
            raise SystemExit(f"reference error {errors} past {REFERENCE_ERROR_CAP} for k={k}")
    return {"x": point.tolist(), "mean": mean.tolist(), "cov": cov.tolist(), "df": df, "normal": normal, "student": student, "referenceErrors": errors}


def strong_case(h, k, r, df):
    cov = [[1.0, r], [r, 1.0]]
    normal, student = float(exact([h, k], cov, None)), float(exact([h, k], cov, float(df)))
    return {"x": [float(h), float(k)], "mean": [0.0, 0.0], "cov": cov, "df": float(df), "normal": normal, "student": student, "referenceErrors": [0.0, 0.0]}


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(rng, k) for k in SIZES for _ in range(CASES_PER_SIZE)] + [strong_case(*pair) for pair in STRONG_PAIRS]
    versions = {"scipy": "1.18.1", "numpy": "2.5.5", "mpmath": "1.3.0"}
    OUT.write_text(json.dumps({"seed": SEED, **versions, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
