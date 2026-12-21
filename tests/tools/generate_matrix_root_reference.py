# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Run with uv run tests/tools/generate_matrix_root_reference.py, then npx prettier --write on the fixture.

Record MSQRTM, MLOGM and MPOLAR formulas with scipy.linalg's sqrtm, logm and polar answers. Where sqrtm or logm
answers a complex or non-finite matrix, the expected answer is #NUM!. Neither is asked of an exactly singular matrix,
where MSQRTM and MLOGM answer #NUM! and scipy roots, infinities or finite numbers that are not a logarithm.
For a rank-deficient matrix polar's U is not unique, so the case says so and the test checks only what holds.
"""

import json
import warnings
from pathlib import Path

import numpy as np
import scipy
import scipy.linalg

SEED = 258
MAX_SIDE = 8
TRIALS = 6
MAX_POLAR_SIDE = 5
POLAR_TRIALS = 3
LARGE_SIDES = (12, 20)
# Entries this far from 1 in magnitude test the Schur form's scaling.
FAR_SCALES = (1e150, 1e-150)
NUM = "#NUM!"
OUTPUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "matrix-root-reference.json"


def literal(a):
    return "{" + ";".join(",".join(map(repr, row)) for row in np.asarray(a, dtype=float).tolist()) + "}"


def real_or_num(answer):
    answer = np.asarray(answer)
    if np.iscomplexobj(answer) or not np.all(np.isfinite(answer)):
        return NUM
    return answer.tolist()


def rotation_blocks(rng, n):
    """A matrix with complex pairs: 2×2 rotations scaled, conjugated by a random orthogonal matrix."""
    t = np.zeros((n, n))
    for i in range(0, n - 1, 2):
        r, theta = rng.uniform(0.5, 3), rng.uniform(0.2, 3)
        t[i : i + 2, i : i + 2] = r * np.array([[np.cos(theta), -np.sin(theta)], [np.sin(theta), np.cos(theta)]])
    if n % 2:
        t[-1, -1] = rng.uniform(0.5, 3)
    t += np.triu(rng.normal(size=(n, n)), 2)
    q, _ = np.linalg.qr(rng.normal(size=(n, n)))
    return q @ t @ q.T


def random_square(rng, n):
    b = rng.normal(size=(n, n))
    yield b + n * np.eye(n)
    yield b @ b.T + 0.1 * np.eye(n)
    yield b
    yield np.eye(n) + 0.3 * b
    yield rotation_blocks(rng, n)
    yield np.triu(rng.uniform(0.5, 2, size=(n, n))) + np.triu(10 * rng.normal(size=(n, n)), 1)


def curated_square():
    yield np.array([[4.0]])
    yield np.array([[-4.0]])
    yield np.array([[0.0, -1.0], [1.0, 0.0]])
    yield np.array([[-1.0, 0.0], [0.0, -1.0]])
    yield np.array([[4.0, 1.0], [0.0, 9.0]])
    yield np.array([[1.0, 1.0], [0.0, 1.0]])
    yield np.array([[2.0, 1.0, 0.0], [0.0, 2.0, 1.0], [0.0, 0.0, 2.0]])
    yield np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 10.0]])
    yield np.array([[0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]])
    yield np.array([[1e-300, 0.0], [0.0, 1.0]])
    yield np.array([[1.0, 1e20], [0.0, 1.0]])
    yield np.array([[2.0, 1e16], [0.0, 2.0]])
    yield np.diag([1e300, 1e-200])
    yield np.diag([1e300, -1e-200])
    # A complex pair just off the negative real axis: the root's real part must come without cancellation.
    yield np.array([[-4.0, 1e-3], [-1e-3, -4.0]])
    for scale in FAR_SCALES:
        yield scale * np.array([[1.0, 2.0], [-3.0, 4.0]])


def squares(rng):
    yield from curated_square()
    for n in range(1, MAX_SIDE + 1):
        for _ in range(TRIALS):
            yield from random_square(rng, n)
    for n in LARGE_SIDES:
        yield from random_square(rng, n)


def singular(a):
    """Whether LU with partial pivoting meets an exact zero pivot, the first of MINVERSE's two tests for a singular matrix.

    MSQRTM and MLOGM answer #NUM! for a singular matrix; the test checks those itself."""
    with np.errstate(all="ignore"), warnings.catch_warnings():
        warnings.simplefilter("ignore")
        lu, _ = scipy.linalg.lu_factor(a, check_finite=False)
    return bool(np.any(np.diag(lu) == 0))


def root_only():
    # logm answers these with rounding of its own, though their principal logarithms are real: complex noise for the
    # first, a lost diagonal for the second. The test checks MLOGM of both against their closed forms.
    yield np.array([[-1.0, 1e-8], [-1e-8, -1.0]])
    yield np.array([[1.0, -1e16], [1e-16, 1.0]])


def root_cases(rng):
    for a in root_only():
        yield {"formula": f"=MSQRTM({literal(a)})", "expected": real_or_num(scipy.linalg.sqrtm(a))}
    for a in squares(rng):
        if singular(a):
            continue
        yield {"formula": f"=MSQRTM({literal(a)})", "expected": real_or_num(scipy.linalg.sqrtm(a))}
        yield {"formula": f"=MLOGM({literal(a)})", "expected": real_or_num(scipy.linalg.logm(a))}


def polar_matrices(rng):
    yield np.array([[1.0, 2.0], [2.0, 4.0]])
    yield np.array([[1.0, 2.0, 3.0]])
    yield np.array([[1.0], [-2.0], [3.0]])
    yield np.array([[3.0, 1.0], [1.0, 3.0], [0.0, 2.0]])
    for scale in FAR_SCALES:
        yield scale * np.array([[1.0, 2.0], [-3.0, 4.0]])
    for m in range(1, MAX_POLAR_SIDE + 1):
        for n in range(1, MAX_POLAR_SIDE + 1):
            for _ in range(POLAR_TRIALS):
                yield rng.normal(size=(m, n))


def polar_cases(rng):
    for a in polar_matrices(rng):
        full_rank = bool(np.linalg.matrix_rank(a) == min(a.shape))
        for side in ("right", "left"):
            u, p = scipy.linalg.polar(a, side)
            yield {"formula": f'=MPOLAR({literal(a)},"U","{side}")', "expected": u.tolist(), "unique": full_rank}
            yield {"formula": f'=MPOLAR({literal(a)},"P","{side}")', "expected": p.tolist(), "unique": True}


def main():
    rng = np.random.default_rng(SEED)
    cases = [*root_cases(rng), *polar_cases(rng)]
    fixture = {"seed": SEED, "numpy": np.__version__, "scipy": scipy.__version__, "cases": cases}
    OUTPUT.write_text(json.dumps(fixture, indent=2, allow_nan=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
