# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "scikit-learn==1.10.0", "scipy==1.18.1"]
# ///
"""Reference answers for OUTLIERS' "mad" and "hampel" and for ANOMALY.SCORE over data drawn from a fixed seed.

- "mad": Iglewicz and Hoaglin's modified z-score 0.6745 (x - median) / MAD written out with numpy; flagged beyond
  the threshold.
- "hampel": R pracma's `hampel(x, k, t0)` written out (R is not installed): for i from k to n - k - 1 (0-based),
  x0 = median of x[i-k..i+k], S0 = 1.4826 * median(|window - x0|), flagged when |x[i] - x0| > t0 * S0; the first
  and last k points are never flagged.
- ANOMALY.SCORE "lof": scikit-learn's LocalOutlierFactor(n_neighbors=k).fit(X), the score -negative_outlier_factor_.
- ANOMALY.SCORE "mahalanobis": scipy.spatial.distance.mahalanobis of each row from the mean with the inverse of
  numpy's sample covariance (np.cov, ddof 1).

Writes tests/engine/fixtures/anomaly-reference.json, which tests/engine/test_anomalyReference.ts compares the engine
against.
Regenerate with:  uv run tests/tools/generate_anomaly_reference.py && yarn format
"""

import json
from pathlib import Path

import numpy as np
from scipy.spatial.distance import mahalanobis
from sklearn.neighbors import LocalOutlierFactor

SEED = 396
CASES = 24
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "anomaly-reference.json"
MODIFIED_Z = 0.6745
HAMPEL_SCALE = 1.4826


def modified_z_flags(x, threshold):
    centre = np.median(x)
    spread = np.median(np.abs(x - centre))
    return (np.abs(MODIFIED_Z * (x - centre) / spread) > threshold).tolist()


def hampel_flags(x, k, t0):
    flags = [False] * len(x)
    for i in range(k, len(x) - k):
        window = x[i - k : i + k + 1]
        x0 = np.median(window)
        s0 = HAMPEL_SCALE * np.median(np.abs(window - x0))
        flags[i] = bool(abs(x[i] - x0) > t0 * s0)
    return flags


def series_case(rng):
    n = int(rng.integers(15, 60))
    x = rng.normal(0, 1, n)
    spikes = rng.choice(n, size=max(1, n // 10), replace=False)
    x[spikes] += rng.choice([-1, 1], size=len(spikes)) * rng.uniform(4, 9, len(spikes))
    threshold, k, t0 = float(rng.choice([2.5, 3.5, 5])), int(rng.integers(1, 6)), float(rng.choice([2, 3, 4]))
    return {"values": x.tolist(), "mad_threshold": threshold, "mad": modified_z_flags(x, threshold),
            "k": k, "t0": t0, "hampel": hampel_flags(x, k, t0)}


def table_case(rng):
    n, width = int(rng.integers(12, 80)), int(rng.integers(1, 4))
    rows = rng.normal(0, 1, (n, width))
    rows[: max(1, n // 12)] += rng.uniform(4, 8, (max(1, n // 12), width))
    k = int(rng.integers(2, 30))
    lof = LocalOutlierFactor(n_neighbors=k).fit(rows)
    inverse = np.linalg.inv(np.atleast_2d(np.cov(rows, rowvar=False)))
    centre = rows.mean(axis=0)
    return {"rows": rows.tolist(), "k": k, "lof": (-lof.negative_outlier_factor_).tolist(),
            "mahalanobis": [float(mahalanobis(row, centre, inverse)) for row in rows]}


def main():
    rng = np.random.default_rng(SEED)
    cases = [{"series": series_case(rng), "table": table_case(rng)} for _ in range(CASES)]
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
