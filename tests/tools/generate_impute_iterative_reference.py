# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scikit-learn==1.10.0"]
# ///
"""Reference tables for IMPUTE's "iterative" method, from scikit-learn's IterativeImputer, and the
BayesianRidge fits it is built on.

Each case is a table with holes (None, a blank cell) imputed by IterativeImputer() at its defaults:
BayesianRidge(), max_iter=10, tol=1e-3, initial_strategy="mean", imputation_order="ascending",
sample_posterior=False. scikit-learn drops a column with no known value (keep_empty_features=False); the
engine leaves it in place, so the column is put back as it was. A table holding text is #VALUE!, checked to be
where scikit-learn raises.

A case is skipped when one of the two stopping rules is near its threshold: the table is imputed again with
IterativeImputer's tol and BayesianRidge's tol each moved by TIE_SHIFT, and a case whose answer then moves is
one where rounding could flip a stop and change the fills by a whole round. A case is also skipped when
scikit-learn's own answer is not stable: the known cells are moved by NUDGE of themselves, a rounding-sized
change, in several sign patterns (see sign_patterns), and a case whose fills then move by more than UNSTABLE × the largest known magnitude is
one where the fills hang on rounding (near-collinear columns, where they are LAPACK's, or a spread far below a
column's mean). The cells are also moved by NUDGE of their column's largest known magnitude, which reaches zeros and the tiny
overlaps of nearly orthogonal columns of very different sizes. A case is also skipped, by rule rather than probe, where a nonconstant column's known
values spread over less than OFFSET_DOMINATED of their magnitude, over the whole table or over the rows a fit trains
on: there the fills follow how the mean was summed. The probes
are empirical: directions of change, not a bound on the conditioning. Small predictors beside columns of 1e18 and 1e100 fail the column-scale probe but are
kept, screened by the rest, as the engine is held to scikit-learn's fills there too. "unstable"
keeps tables found by review, each checked to be caught by the screen, with scikit-learn's fills.

Each "ridges" entry is BayesianRidge() fitted to x (rows) and y: its coef_ and intercept_, over tall, square and
wide x, a constant y, a constant column, a single row, a large intercept, a fit that runs to the update cap, and predictors of very different sizes
(small columns beside 1e18 and 1e100, a small correlated part beside a large one, a small pair beside 1e140 at two sizes, sparse 0/1 tables, and a 0/1 table with dependent columns).

Writes tests/engine/fixtures/impute-iterative-reference.json, which tests/engine/test_imputeIterative.ts
compares the engine against; "ran_out" is True where the change between rounds never fell under tol within
max_iter (scikit-learn 1.10 does not warn), read from n_iter_ of a run allowed one round more; a #VALUE! case is a
table with text, which scikit-learn rejects and so did not run, and it is False there; any other error is raised.
Regenerate with:  uv run tests/tools/generate_impute_iterative_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import numpy as np
from sklearn.impute import IterativeImputer
from sklearn.linear_model import BayesianRidge

SEED = 259
RANDOM_CASES = 70
TOL = 1e-3
MAX_ITER = 10
TIE_SHIFT = 1e-6
SAME_ANSWER = 1e-11
NUDGE = 1e-12
OFFSET_DOMINATED = 1e-6
UNSTABLE = 1e-9
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "impute-iterative-reference.json"
LETTERS = "ABCDEFGHIJ"


def correlated_table(rng: random.Random) -> list[list]:
    """Columns that are each a line in one shared latent value plus noise, with holes."""
    rows, width = rng.randint(4, 30), rng.randint(2, 5)
    slopes = [rng.uniform(-3, 3) for _ in range(width)]
    offsets = [rng.uniform(-20, 20) for _ in range(width)]
    noise = rng.choice([0.01, 0.5, 3.0])
    share = rng.choice([0.1, 0.25, 0.4])
    table = []
    for _ in range(rows):
        latent = rng.gauss(0, 5)
        table.append([round(slopes[c] * latent + offsets[c] + rng.gauss(0, noise), 3) for c in range(width)])
    return [[None if rng.random() < share else cell for cell in row] for row in table]


def as_array(table: list[list]) -> np.ndarray:
    has_text = any(isinstance(cell, str) for row in table for cell in row)
    return np.array([[np.nan if cell is None else cell for cell in row] for row in table], dtype=object if has_text else float)


def imputer(imputer_tol: float = TOL, ridge_tol: float = TOL, max_iter: int = MAX_ITER) -> IterativeImputer:
    """IterativeImputer at its defaults, but for the tols and max_iter given."""
    return IterativeImputer(estimator=BayesianRidge(tol=ridge_tol), tol=imputer_tol, max_iter=max_iter)


def imputed(array: np.ndarray, *settings) -> np.ndarray:
    return imputer(*settings).fit_transform(array)


def ran_out(array: np.ndarray) -> bool:
    """Whether max_iter ended the rounds: a run allowed one round more reaches it."""
    longer = imputer(max_iter=MAX_ITER + 1)
    longer.fit_transform(array)
    return longer.n_iter_ > MAX_ITER


def largest_known(array: np.ndarray) -> float:
    known = array[~np.isnan(array)]
    return float(np.max(np.abs(known))) if known.size else 0.0


def moved(out: np.ndarray, other: np.ndarray, limit: float) -> bool:
    return bool(np.max(np.abs(other - out), initial=0.0) > limit)


def near_a_stop(array: np.ndarray, out: np.ndarray) -> bool:
    shifts = [(TOL * (1 + TIE_SHIFT), TOL), (TOL * (1 - TIE_SHIFT), TOL), (TOL, TOL * (1 + TIE_SHIFT)), (TOL, TOL * (1 - TIE_SHIFT))]
    return any(moved(out, imputed(array, *shift), SAME_ANSWER * largest_known(array)) for shift in shifts)


def unstable(array: np.ndarray, out: np.ndarray, by_column: bool = True) -> bool:
    """Whether a rounding-sized change to the known cells moves the fills past UNSTABLE, for any of the sign_patterns.
    The change is NUDGE of each cell and, `by_column`, also NUDGE of its column's largest known magnitude, which moves
    a zero or a cell small beside its column and so the tiny overlaps between nearly orthogonal columns of very
    different sizes."""
    signs = sign_patterns(array)
    column_scale = np.nan_to_num(np.abs(array)).max(axis=0)
    nudges = [imputed(array * (1 + NUDGE * sign)) for sign in signs]
    nudges += [imputed(array + NUDGE * column_scale * sign) for sign in signs] if by_column else []
    return any(moved(out, nudged, UNSTABLE * largest_known(array)) for nudged in nudges)


def sign_patterns(array: np.ndarray) -> list[np.ndarray]:
    """±1 or 0 for each cell: alternating cell by cell along the rows, alternating down each column, and, for each
    column with a missing cell, whole rows alternating by their position among the rows that column is known in, so
    the rows a fit is trained on always see both signs, and that column alone alternating the same way, so a fit's
    target moves without its predictors."""
    rows, columns = np.indices(array.shape)
    patterns = [np.where((rows * array.shape[1] + columns) % 2 == 0, 1.0, -1.0), np.where(rows % 2 == 0, 1.0, -1.0)]
    for target in range(array.shape[1]):
        known = ~np.isnan(array[:, target])
        if known.all():
            continue
        position = np.cumsum(known) - 1
        row_signs = np.where(known & (position % 2 == 1), -1.0, 1.0)
        patterns.append(np.repeat(row_signs[:, None], array.shape[1], axis=1))
        patterns.append(np.where(columns == target, row_signs[:, None], 0.0))
    return patterns


def restored(table: list[list], out: np.ndarray) -> list[list]:
    """scikit-learn's answer with every column that had no known value put back as it was."""
    kept = [c for c in range(len(table[0])) if any(row[c] is not None for row in table)]
    rows = []
    for r, row in enumerate(table):
        cells = list(row)
        for position, column in enumerate(kept):
            cells[column] = out[r, position]
        rows.append(cells)
    return rows


def cell_text(cell) -> str:
    if cell is None:
        return ""
    return cell if isinstance(cell, str) else repr(float(cell))


def offset_dominated(array: np.ndarray) -> bool:
    """Whether a nonconstant column's known values spread over less than OFFSET_DOMINATED of their magnitude, over the
    whole table or over the rows a fit trains on (those where a column with a missing cell is known): there a mean
    rounded one way or another moves every centred value, and the fills follow how the mean was summed."""
    targets = [~np.isnan(array[:, t]) for t in range(array.shape[1]) if np.isnan(array[:, t]).any()]
    row_sets = [np.ones(array.shape[0], dtype=bool)] + targets
    return any(spread_dominated(array[rows, c]) for rows in row_sets for c in range(array.shape[1]))


def spread_dominated(values: np.ndarray) -> bool:
    known = values[~np.isnan(values)]
    return len(known) > 1 and 0 < np.ptp(known) < OFFSET_DOMINATED * np.abs(known).max()


def screened_out(array: np.ndarray, out: np.ndarray, by_column: bool = True) -> bool:
    return offset_dominated(array) or near_a_stop(array, out) or unstable(array, out, by_column)


def formula(table: list[list], header: bool) -> str:
    height = len(table) + (1 if header else 0)
    return f'=IMPUTE(A1:{LETTERS[len(table[0]) - 1]}{height},"iterative",5,{"TRUE" if header else "FALSE"})'


def case(table: list[list], header: bool = False, by_column: bool = True) -> dict | None:
    head = [[f"h{c + 1}" for c in range(len(table[0]))]] if header else []
    cells = [[cell_text(cell) for cell in row] for row in head + table]
    if any(isinstance(cell, str) for row in table for cell in row):
        assert rejects_text(table), "scikit-learn accepted a table with text"
        return {"formula": formula(table, header), "rows": cells, "values": [["#VALUE!"]], "ran_out": False}
    array = as_array(table)
    out = imputed(array)
    if screened_out(array, out, by_column):
        return None
    values = head + [[cell_text(cell) for cell in row] for row in restored(table, out)]
    return {"formula": formula(table, header), "rows": cells, "values": values, "ran_out": ran_out(array)}


def rejects_text(table: list[list]) -> bool:
    try:
        imputed(as_array(table))
    except ValueError:
        return True
    return False


def unstable_case(table: list[list], kind: str) -> dict:
    array = as_array(table)
    out = imputed(array)
    assert screened_out(array, out), "a table found in review passes the screen"
    rows = [[cell_text(cell) for cell in row] for row in table]
    return {"kind": kind, "rows": rows, "values": [[cell_text(cell) for cell in row] for row in restored(table, out)]}


def offset_table() -> list[list]:
    """A predictor whose spread sits far below its mean: a mean summed in order loses the spread, numpy's does not."""
    centre, gap = 1e15 + 32, 1024.0
    pairs = [[[centre - gap, -gap], [centre + gap, gap]] for _ in range(512)]
    return [row for pair in pairs for row in pair] + [[0.0, None]]


def target_only_table() -> list[list]:
    """Two predictors whose every whole-row sign pattern keeps the target equal to the first: only a change to the
    target alone shows the fill hanging on rounding."""
    b = 322000000.0
    return [[b, 1.0, b], [-b, -1.0, -b], [0.0, 1.0, 0.0], [0.0, -1.0, 0.0], [0.0, b, None]]


def unstable_cases() -> list[dict]:
    """Tables found in review. "collinear": the fills are LAPACK's rounding. "offset": the fill moves with a
    rounding-sized change to the inputs, but is fixed by the inputs given, and the engine must reproduce it.
    "outside": the fill is decided by a tiny overlap of nearly orthogonal columns of very different sizes, or by a
    rounded mean, and the engine only has to answer finite fills."""
    near = [[1000.0, 1000.0, 1000.0], [2000.0, 2000.001, 2000.0], [3000.0, 3000.0, 3000.0], [4000.0, 4000.0, 4000.0], [4000.0, 0.0, None]]
    exact = [[1000.0, 1000.0, 1000.0], [2000.0, 2000.0, 2000.0], [3000.0, 3000.0, 3000.0], [4000.0, 4000.0, 4000.0], [4000.0, 0.0, None]]
    overlaps = [unstable_case(overlap_table(rows, small), "outside") for rows, small in [(128, 2.56e-14), (4, 1e-15)]]
    overlaps += [unstable_case(alternating_offset_table(), "outside"), unstable_case(masked_offset_table(), "outside")]
    overlaps += [unstable_case(one_predictor_offset_table(), "outside"), unstable_case(training_offset_table(), "outside")]
    overlaps += [unstable_case(target_only_table(), "outside")]
    return [unstable_case(near, "collinear"), unstable_case(exact, "collinear"), unstable_case(offset_table(), "offset")] + overlaps


def alternating_offset_table() -> list[list]:
    """A predictor's spread far below its mean, with the target known only on every other row: the fill hangs on
    rounding the mean, and only signs that vary among the known rows move it."""
    c = 1e15 + 0.5
    return [[c - 64.0, -64.0], [0.0, None], [c + 64.0, 64.0], [0.0, None]] * 6


def masked_offset_table() -> list[list]:
    """The alternating offset with the target known on rows no fixed pattern alternates over."""
    table: list[list] = [[0.0, None] for _ in range(37)]
    known_rows = [2, 4, 6, 10, 14, 16, 18, 20, 28, 30, 34, 36]
    for position, row in enumerate(known_rows):
        spread = -64.0 if position % 2 == 0 else 64.0
        table[row] = [1e15 + 0.5 + spread, spread]
    return table


def one_predictor_offset_table() -> list[list]:
    """One predictor and its target both near 1e15 with a spread of tens: no sign pattern needs to move it, the
    offset rule sets it aside."""
    xs = [1e15 + d for d in [45.875, 6.5, -5.5, -19.75, 1.5, 55.125]]
    return [[x, x + 1.125] for x in xs] + [[0.0, None]]


def training_offset_table() -> list[list]:
    """A predictor near 6e14 spread over hundreds on the rows its target is known in, and 0 on the row to fill: the
    whole column spreads widely, its training rows do not."""
    c = 600000000000000.25
    rows = [[c + d, y] for d, y in zip([-800.0, -200.0, -300.0, 300.0, 200.0, 800.0], [-500.0, -500.0, 0.0, 0.0, 500.0, 500.0])]
    return rows + [[0.0, None]]


def overlap_table(rows: int, small: float) -> list[list]:
    """Nearly orthogonal predictors of very different sizes, whose tiny overlap decides the fill: scikit-learn's and
    the engine's SVDs resolve it differently, and a change of NUDGE at column scale moves it."""
    head = [[1e9, small, 1e12], [-1e9, -small, -1e12], [0.0, 1.0, 0.0], [0.0, -1.0, 0.0]]
    return head + [[0.0, 0.0, 0.0] for _ in range(rows - len(head))] + [[0.0, 1e9, None]]


def mixed_scale_table(big: float = 1e18) -> list[list]:
    """A pair of small predictors beside columns of `big`: each pair of columns must be judged on its own lengths."""
    return [[big, 0.0, 0.0, 0.0], [-big, 0.0, 0.0, 0.0], [0.0, 1.0, 1.0, 1.0], [0.0, -1.0, -1.0, -1.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, -1.0, 0.0], [0.0, 0.0, big, None]]


def subnormal_pair_table(unit: float = 1e-16) -> list[list]:
    """Two small correlated predictors beside a column of 1e140: scaled together, their squares near the subnormals."""
    big = 1e140
    small = [[6 * unit, 3 * unit], [-6 * unit, -3 * unit], [11 * unit, 5 * unit], [-11 * unit, -5 * unit]]
    return [[big, 0.0, 0.0, 0.0], [-big, 0.0, 0.0, 0.0]] + [[0.0, a, b, 0.0] for a, b in small] + [[0.0, 0.0, 0.0, None]]


def binary_table() -> list[list]:
    """A sparse 0/1 table whose centred fit leaves a column of a single subnormal: its rotations round to nothing."""
    table: list[list] = [[0.0] * 8 for _ in range(8)]
    for row, column in [(1, 0), (1, 1), (1, 6), (2, 1), (2, 3)]:
        table[row][column] = 1.0
    table[7][7] = None
    return table


def dependent_binary_table(signed: bool = False) -> list[list]:
    """A 0/1 table with dependent columns, whose centred fit leaves cancellation residue in one column; `signed`
    puts +1 and -1 in the target of two equal rows, so its true coefficients are 0 and both fits give only rounding:
    it is checked as a table, not as a fit."""
    rows = "00010100 10010011 00010100 01100100 00001100 00000000 00000000 00011000 00000000".split()
    table: list[list] = [[float(bit) for bit in row] + [0.0] for row in rows]
    if signed:
        table[0][8], table[2][8] = 1.0, -1.0
    table[8][8] = None
    return table


def small_beside_large_table() -> list[list]:
    """A small part of a predictor correlated with another, beside a large part: the pair must still be rotated."""
    big = 1e18
    return [[big, 1.0, 1.0], [-big, -1.0, -1.0], [0.0, 1.0, 1.0], [0.0, -1.0, -1.0], [0.0, big, None]]


RIDGE_SHAPES = [(12, 2), (30, 4), (5, 5), (3, 6), (1, 2), (8, 1)]


def ridge(xs: list[list[float]], ys: list[float]) -> dict:
    fit = BayesianRidge().fit(np.array(xs), np.array(ys))
    return {"x": xs, "y": ys, "coef": [float(c) for c in fit.coef_], "intercept": float(fit.intercept_)}


def capped_ridge() -> dict:
    """Four identical predictors whose updates never settle: the fit stops at BayesianRidge's update cap, and its
    coefficients show where that cap is."""
    xs = [[-1.0] * 4, [1.0] * 4, [0.0] * 4, [0.0] * 4]
    ys = [-50.0, 50.0, -85.5, 85.5]
    assert BayesianRidge().fit(np.array(xs), np.array(ys)).n_iter_ == BayesianRidge().max_iter, "the fit settled"
    return ridge(xs, ys)


def ridge_cases(rng: random.Random) -> list[dict]:
    cases = []
    for rows, width in RIDGE_SHAPES:
        xs = [[round(rng.uniform(-10, 10), 3) for _ in range(width)] for _ in range(rows)]
        ys = [round(sum((c + 1) * x for c, x in enumerate(row)) + rng.gauss(0, 1), 3) for row in xs]
        cases.append(ridge(xs, ys))
    cases.append(ridge([[1.0, 2.0], [2.0, 2.0], [3.0, 2.0], [4.0, 2.0]], [1.5, 2.5, 2.0, 4.0]))
    cases.append(ridge([[1.0, 5.0], [2.0, 3.0], [3.0, 8.0]], [7.0, 7.0, 7.0]))
    cases.append(ridge([[1.0, 5.0], [2.0, 3.5], [3.0, 8.0], [4.5, 1.0]], [1e6 + 1.0, 1e6 + 2.5, 1e6 + 2.0, 1e6 + 6.0]))
    cases.append(capped_ridge())
    for table in [mixed_scale_table(), mixed_scale_table(1e100), small_beside_large_table(), subnormal_pair_table(), subnormal_pair_table(1e-170), binary_table(), dependent_binary_table()]:
        known = table[:-1]
        cases.append(ridge([row[:-1] for row in known], [row[-1] for row in known]))
    return cases


def special_tables() -> list[tuple[list[list], bool, bool]]:
    no_blanks = [[1.0, 2.0], [3.0, 5.0], [4.0, 9.0]]
    blank_column = [[1.0, None, 2.0], [2.0, None, None], [None, None, 6.5], [4.0, None, 8.0], [5.0, None, 9.5]]
    one_column = [[1.0], [None], [4.0], [None], [7.5]]
    one_known_column = [[1.0, None], [None, None], [4.0, None]]
    constant = [[2.0, 1.0, 5.0], [2.0, None, 7.0], [None, 3.0, 9.5], [2.0, 4.0, None], [2.0, 5.5, 13.0]]
    every_column = [[1.0, None, 3.0], [None, 4.0, 5.5], [3.0, 6.5, None], [4.5, None, 9.0], [5.0, 9.0, 11.0], [None, 10.0, 12.5]]
    all_zero = [[0.0, None], [None, 0.0], [0.0, 0.0], [0.0, None]]
    text = [["a", 1.0], [None, 2.0], ["b", 3.0]]
    header = [[1.0, 10.0], [None, 21.0], [3.0, None], [4.0, 39.5], [5.5, 52.0]]
    tiny, huge = scaled(every_column, 1e-150), scaled(every_column, 1e150)
    tables = [no_blanks, blank_column, one_column, one_known_column, constant, every_column, all_zero, text, tiny, huge]
    tables += [subnormal_pair_table(), subnormal_pair_table(1e-170), binary_table(), dependent_binary_table(), dependent_binary_table(True)]
    beyond = [mixed_scale_table(), mixed_scale_table(1e100), small_beside_large_table()]
    return [(table, False, True) for table in tables] + [(table, False, False) for table in beyond] + [(header, True, True)]


def scaled(table: list[list], factor: float) -> list[list]:
    return [[None if cell is None else cell * factor for cell in row] for row in table]


def main() -> None:
    rng = random.Random(SEED)
    ridges = ridge_cases(rng)
    cases = [found for table, header, by_column in special_tables() if (found := case(table, header, by_column)) is not None]
    assert len(cases) == len(special_tables()), "a special table sits near a stopping threshold"
    while len(cases) < RANDOM_CASES:
        found = case(correlated_table(rng), header=rng.random() < 0.1)
        if found is not None:
            cases.append(found)
    assert any(found["ran_out"] for found in cases[len(special_tables()) :]), "no generated table runs out of max_iter"
    OUT.write_text(json.dumps({"seed": SEED, "ridges": ridges, "tables": cases, "unstable": unstable_cases()}, indent=1) + "\n")
    print(f"wrote {len(cases)} tables to {OUT}, {sum(found['ran_out'] for found in cases)} ran out of rounds")


if __name__ == "__main__":
    main()
