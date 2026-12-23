# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for MCD, from scikit-learn's MinCovDet.

Writes tests/engine/fixtures/mcd-reference.json, which tests/engine/test_mcd.ts compares the engine
against: for each table, seed and support fraction, MinCovDet(support_fraction, random_state=seed).fit's
raw_support_, support_, location_, covariance_ and dist_. The tables are drawn from Python's random with
values to six decimals, so in more than one column no two distances tie at a support's edge, where numpy's
argpartition picks among equal values in an order of its own and the engine keeps the earlier row. In one
column the two ends of the shortest half can lie equally far from its middle, and which one the raw support
keeps follows numpy's argsort order: those rows are recorded as rawEdgeTies. Cases cover the one-column
path, the path up to 500 rows (a table whose seeds 0 and 1 reach different supports among them), the path
past 500 rows below and at 1500, and past 1500, with outliers planted and without; a support fraction
leaving p or fewer rows is not drawn, as its covariance is singular and the engine refuses it. One case
puts a column of tiny values beside whole numbers, where pinvh drops the small direction.
Regenerate with:  uv run tests/tools/generate_mcd_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn.covariance import MinCovDet

SEED = 4021
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "mcd-reference.json"
DECIMALS = 6

rng = random.Random(SEED)
cases = []


def table(rows, width, outliers, spread=1.0):
    mixing = [[rng.uniform(-1, 1) for _ in range(width)] for _ in range(width)]
    centre = [rng.uniform(-5, 5) for _ in range(width)]
    out = []
    for at in range(rows):
        z = [rng.gauss(0, spread) for _ in range(width)]
        row = [centre[j] + z[j] + 0.6 * sum(mixing[j][k] * z[k] for k in range(width)) for j in range(width)]
        if at < outliers:
            row = [value + rng.choice([-1, 1]) * rng.uniform(6, 12) for value in row]
        out.append([round(value, DECIMALS) for value in row])
    rng.shuffle(out)
    return out


def edge_ties(X, fraction):
    """One-column rows tied at the raw support's edge: there numpy's argsort order picks which is kept."""
    n = len(X)
    if X.shape[1] != 1:
        return []
    h = min(int(np.ceil(0.5 * (n + 2))), n) if fraction is None else int(fraction * n)
    if h >= n:
        return []
    xs = np.sort(X.ravel())
    diff = xs[h:] - xs[: n - h]
    starts = np.where(diff == diff.min())[0]
    centre = 0.5 * (xs[h + starts] + xs[starts]).mean()
    gaps = np.abs(X.ravel() - centre)
    edge = np.sort(gaps)[h - 1]
    tied = [int(i) for i in np.where(gaps == edge)[0]]
    return tied if len(tied) > 1 else []


def case(rows, seed, fraction):
    X = np.array(rows, dtype=float)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        fit = MinCovDet(support_fraction=fraction, random_state=seed).fit(X)
    cases.append(
        {
            "rows": rows,
            "seed": seed,
            "fraction": fraction,
            "rawSupport": [bool(v) for v in fit.raw_support_],
            "rawEdgeTies": edge_ties(X, fraction),
            "support": [bool(v) for v in fit.support_],
            "location": [float(v) for v in fit.location_],
            "covariance": [[float(v) for v in row] for row in fit.covariance_],
            "distances": [float(v) for v in fit.dist_],
        }
    )


for width in (1, 2, 3, 5):
    for rows in (8, 25, 60, 200):
        if rows <= width + 2:
            continue
        data = table(rows, width, rng.randrange(rows // 4 + 1))
        case(data, rng.randrange(2**32), None)
        fraction = rng.choice([0.6, 0.75, 0.9, 1.0])
        # A support of p or fewer rows has a singular covariance, which the engine refuses; tests/engine/test_mcd.ts states it.
        if int(fraction * rows) > width:
            case(data, rng.randrange(2**32), fraction)

seed_sensitive = table(60, 3, 0)
case(seed_sensitive, 0, None)
case(seed_sensitive, 1, None)

# A column of values around 1e-9 beside one of whole numbers: the covariance's small direction is below pinvh's cutoff, which
# drops it, so the spike in row 4 is not an outlier to scikit-learn.
case([[i, (10 if i == 4 else i % 2) * 1e-9] for i in range(10)], 0, 1.0)
# The same with a support of fewer rows than the table, where the dropped direction decides which rows each step keeps.
case([[i, ((i % 2) + (10 if i in (4, 17) else 0)) * 1e-9] for i in range(30)], 0, None)
# One column far from zero: numpy adds a lone column pairwise, so its mean keeps the small differences.
# Its last value sits where a mean added left to right would push it past the reweighting cutoff.
case([[1e14 + (1.5 if i == 1023 else i % 2)] for i in range(1024)], 0, 1.0)
# Columns on scales a single shared rescaling cannot hold together; scikit-learn warns and fits.
case([[1e100, 0], [-1e100, 0], [0, 1e-100], [0, -1e-100]], 0, 1.0)
# A support whose small axis a shared rescaling rounds to a subnormal pivot, so its ranking needs each axis on its own scale.
MIXED = [[34, 42], [85, 94], [20, 65], [24, 37], [51, 3], [7, 37], [95, 42], [79, 13], [55, 62], [68, 58], [93, 1], [80, 33]]
case([[a * 2.0**266, b * 2.0**-271] for a, b in MIXED], 0, None)

for rows, width in ((501, 2), (900, 3), (1500, 2), (1501, 2)):
    case(table(rows, width, rows // 10), rng.randrange(2**32), None)

OUT.write_text(json.dumps({"cases": cases}, indent=2) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
