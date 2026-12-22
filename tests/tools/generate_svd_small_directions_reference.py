# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0", "mpmath==1.3.0"]
# ///
"""Reference answers for singular directions at or below σmax·ε that the matrix determines.

- "svd": a matrix whose small singular values are exact structure or column scaling (graded), and its SVD worked in
  120-digit arithmetic by mpmath: the singular values, and for each one well apart from the others the unit vector on
  the side MSVD completes (U for a tall matrix, V for a wide one), with MSVD's sign rule (largest magnitude positive).
- "nmf": scikit-learn's NMF(init="nndsvd", solver="cd") of a table whose second component sits below σmax·ε.
- "subspace": scipy.linalg's orth and null_space widths, and numpy's cond, of the structured examples.

Writes tests/engine/fixtures/svd-small-directions-reference.json, which tests/engine/test_svdSmallDirections.ts compares
the engine against. Regenerate with:
    uv run tests/tools/generate_svd_small_directions_reference.py && yarn format
"""

import json
import warnings
from pathlib import Path

import mpmath as mp
import numpy as np
import scipy.linalg
from sklearn.decomposition import NMF

SEED = 52
GRADED_CASES = 60
MOST_SIDE = 6
# Column scales reach this far either side of 1, past 1/ε so the smallest values fall below σmax·ε.
SCALE_EXPONENT = 40
# A direction is compared only where its value is this far, relatively, from every other one.
SEPARATION = 1e-6
mp.mp.dps = 120
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "svd-small-directions-reference.json"


def signed(vector):
    largest = max(range(len(vector)), key=lambda at: abs(vector[at]))
    return vector if vector[largest] > 0 else [-value for value in vector]


def exact_svd(a):
    """Values descending and, for each well separated one, its unit vector on the side MSVD completes (else None)."""
    tall = a.shape[0] >= a.shape[1]
    work = a if tall else a.T
    u, s, _ = mp.svd_r(mp.matrix(work.tolist()))
    values = [s[i] for i in range(work.shape[1])]
    order = sorted(range(len(values)), key=lambda i: -values[i])

    def vector(k):
        others = [abs(values[k] - values[i]) for i in range(len(values)) if i != k]
        if values[k] == 0 or (others and min(others) <= SEPARATION * values[k]):
            return None
        return signed([float(u[row, k]) for row in range(work.shape[0])])

    return [float(values[k]) for k in order], [vector(k) for k in order]


def svd_case(name, a):
    values, vectors = exact_svd(np.array(a, dtype=float))
    return {"kind": "svd", "name": name, "matrix": a, "values": values, "vectors": vectors}


def graded(rng):
    rows, columns = rng.integers(1, MOST_SIDE + 1, size=2)
    scales = 2.0 ** rng.integers(-SCALE_EXPONENT, SCALE_EXPONENT + 1, size=columns)
    return (rng.standard_normal((rows, columns)) * scales).tolist()


def nmf_case(table, count):
    model = NMF(n_components=count, init="nndsvd", solver="cd", random_state=SEED)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        weights = model.fit_transform(np.array(table))
    return {"kind": "nmf", "table": table, "count": count, "weights": weights.tolist(), "components": model.components_.tolist(), "error": float(model.reconstruction_err_)}


def subspace_case(a, rcond):
    m = np.array(a, dtype=float)
    cond = np.linalg.cond(m)
    return {
        "kind": "subspace",
        "matrix": a,
        "rcond": rcond,
        "orth": int(scipy.linalg.orth(m, rcond=rcond).shape[1]),
        "null": int(scipy.linalg.null_space(m, rcond=rcond).shape[1]),
        "cond": float(cond) if np.isfinite(cond) else None,
    }


rng = np.random.default_rng(SEED)
small = 2.0**-36
cases = [
    svd_case("an exact direction below σmax·ε", [[2.0**54, 0.0, 0.0], [0.0, 0.0, 1.0]]),
    svd_case("a block far below the largest", [[2.0**100, 0.0, 0.0], [0.0, small, small / 2], [0.0, 0.0, small / 2]]),
    svd_case("tiny dependent columns", [[1.0, 0.0, 0.0], [0.0, 1e-17, 1e-17], [0.0, 0.0, 0.0]]),
    svd_case("tiny nearly dependent columns", [[1.0, 0.0, 0.0], [0.0, 1e-15, 4e-17], [0.0, 0.0, 1e-15]]),
    *[svd_case(f"graded {index}", graded(rng)) for index in range(GRADED_CASES)],
    nmf_case([[2.0**54, 0.0, 0.0], [0.0, 0.0, 1.0]], 2),
    *[nmf_case([[2.0**p, 0.0, 0.0], [0.0, small, small / 2], [0.0, 0.0, small / 2]], 2) for p in (0, 100, 682)],
    subspace_case([[1.0, 0.0, 0.0], [0.0, 1e-17, 1e-17], [0.0, 0.0, 0.0]], None),
    subspace_case([[1.0, 0.0, 0.0], [0.0, 1e-15, 4e-17], [0.0, 0.0, 1e-15]], 1.01e-15),
]
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
