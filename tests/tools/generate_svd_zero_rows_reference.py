# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for an SVD whose table is followed by rows of zeros.

Each case is a small table and how many all-zero rows follow it. numpy's svd(full_matrices=False) of the padded
table, its signs turned by scikit-learn's svd_flip (u-based, as MSVD turns them): the singular values and V. And
scikit-learn's NMF(n_components=1, init="nndsvd", solver="cd") on the padded table: components_, W's rows for the
table (the zero rows' weights are 0) and reconstruction_err_. For these tables the padding changes none of them beyond rounding; in
general rows of zeros below a tall table keep its singular values and V up to sign.

Writes tests/engine/fixtures/svd-zero-rows-reference.json, which tests/engine/test_svdZeroRows.ts compares the engine
against. Regenerate with:
    uv run tests/tools/generate_svd_zero_rows_reference.py && yarn format
"""

import json
import warnings
from pathlib import Path

import numpy as np
from sklearn.decomposition import NMF
from sklearn.utils.extmath import svd_flip

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "svd-zero-rows-reference.json"
# How far each table is padded: the height of the issue's reference.
SHEET_ROWS = 16384
TABLES = [
    # Two columns whose normalised cross product sits below rows·ε once the table reaches the reference height (#90).
    [[1.44e-12, 1.44e-24], [1.44e-24, 1.44e-12]],
    # Off-diagonal entries far below rows·ε of the diagonal, which rotations must still turn.
    [[2.0, 2.0**-44], [2.0**-44, 1.0], [0.0, 0.5]],
    [[3.0, 1e-13, 0.0], [1e-13, 2.0, 1e-13], [0.0, 1e-13, 1.0]],
    [[4.0, 3e-14, 1e-14], [2e-14, 2.0, 0.0], [0.0, 1e-14, 1.0], [0.5, 0.0, 0.0]],
]


def svd_reference(padded):
    u, s, vt = np.linalg.svd(padded, full_matrices=False)
    u, vt = svd_flip(u, vt)
    return s.tolist(), vt.T.tolist()


def nmf_reference(padded, rows):
    model = NMF(n_components=1, init="nndsvd", solver="cd", random_state=0)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        weights = model.fit_transform(padded)
    return {"weights": weights[:rows].tolist(), "components": model.components_.tolist(), "error": float(model.reconstruction_err_)}


def case(table):
    top = np.array(table)
    padded = np.vstack([top, np.zeros((SHEET_ROWS - len(top), top.shape[1]))])
    values, v = svd_reference(padded)
    return {"table": table, "zero_rows": SHEET_ROWS - len(top), "values": values, "v": v, "nmf": nmf_reference(padded, len(top))}


cases = [case(table) for table in TABLES]
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
