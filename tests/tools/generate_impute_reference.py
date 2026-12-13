# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scikit-learn==1.10.0"]
# ///
"""Reference tables for IMPUTE, from scikit-learn's SimpleImputer and KNNImputer.

Each case is a table with holes (None, a blank cell) imputed by SimpleImputer(strategy="mean" |
"median" | "most_frequent") or KNNImputer(n_neighbors=k) (nan_euclidean, uniform weights). scikit-learn
drops a column with no known value (keep_empty_features=False); the engine leaves it in place, so the
column is put back as it was. A KNN case whose k-th and next nearest donors tie in distance is skipped,
since numpy's argpartition picks among tied rows in no documented order. A table holding text is
#VALUE! for mean, median and knn, each checked to be where scikit-learn raises.

Writes tests/engine/fixtures/impute-reference.json, which tests/engine/test_impute.ts compares the
engine against (numbers to a relative 1e-9, text exactly).
Regenerate with:  uv run tests/tools/generate_impute_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import numpy as np
from sklearn.impute import KNNImputer, SimpleImputer
from sklearn.metrics.pairwise import nan_euclidean_distances

SEED = 1726
RANDOM_CASES = 80
TIE_GAP = 1e-9
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "impute-reference.json"
SIMPLE = ["mean", "median", "most_frequent"]
LETTERS = "ABCDEFGHIJ"
WORDS = ["red", "blue", "green", "Blue"]


def number(rng: random.Random, discrete: bool) -> float:
    return float(rng.randint(-3, 3)) if discrete else round(rng.uniform(-50, 50), 3)


def holed_table(rng: random.Random, discrete: bool) -> list[list]:
    rows, width = rng.randint(3, 25), rng.randint(1, 5)
    share = rng.choice([0.1, 0.3, 0.5])
    table = [[None if rng.random() < share else number(rng, discrete) for _ in range(width)] for _ in range(rows)]
    if rng.random() < 0.15:
        column = rng.randrange(width)
        for row in table:
            row[column] = None
    return table


def as_array(table: list[list]) -> np.ndarray:
    return np.array([[np.nan if cell is None else cell for cell in row] for row in table], dtype=object if has_text(table) else float)


def has_text(table: list[list]) -> bool:
    return any(isinstance(cell, str) for row in table for cell in row)


def knn_ties(array: np.ndarray, k: int) -> bool:
    """Whether some receiver's k-th and (k+1)-th nearest donors for a missing column are at one distance."""
    distances = nan_euclidean_distances(array, array)
    for at, row in enumerate(array):
        for column in np.flatnonzero(np.isnan(row)):
            donors = [d for d in np.flatnonzero(~np.isnan(array[:, column])) if d != at]
            ranked = sorted(distances[at, d] for d in donors if not np.isnan(distances[at, d]))
            if k < len(ranked) and abs(ranked[k] - ranked[k - 1]) <= TIE_GAP * max(1.0, ranked[k]):
                return True
    return False


def imputer(method: str, k: int):
    return KNNImputer(n_neighbors=k) if method == "knn" else SimpleImputer(strategy=method)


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


def formula(table: list[list], method: str, k: int, header: bool) -> str:
    height = len(table) + (1 if header else 0)
    ref = f"A1:{LETTERS[len(table[0]) - 1]}{height}"
    return f'=IMPUTE({ref},"{method}",{k},{"TRUE" if header else "FALSE"})'


def case(table: list[list], method: str, k: int, header: bool = False) -> dict:
    head = [[f"h{c + 1}" for c in range(len(table[0]))]] if header else []
    cells = [[cell_text(cell) for cell in row] for row in head + table]
    try:
        out = imputer(method, k).fit_transform(as_array(table))
        values = head + [[cell_text(cell) for cell in row] for row in restored(table, out)]
    except ValueError:
        values = [["#VALUE!"]]
    return {"formula": formula(table, method, k, header), "rows": cells, "values": values}


def special_cases() -> list[dict]:
    text_table = [["red", 1.0], [None, 2.0], ["blue", None], ["red", 4.0], ["blue", 4.0], [None, 1.0]]
    tied = [[1.0, 1.0], [2.0, 2.0], [None, 2.0], [2.0, None], [1.0, 1.0]]
    lonely = [[1.0, None], [None, 5.0], [3.0, None], [None, 7.0]]
    cases = [case(text_table, "most_frequent", 5), case(tied, "most_frequent", 5), case(lonely, "knn", 2), case(lonely, "mean", 5)]
    cases += [case(text_table, method, 5) for method in ["mean", "median", "knn"]]
    cases.append(case([[1.0, None], [None, None], [3.0, None]], "knn", 1, header=True))
    return cases


def main() -> None:
    rng = random.Random(SEED)
    cases = special_cases()
    while len(cases) < RANDOM_CASES:
        method = rng.choice(SIMPLE + ["knn", "knn"])
        table = holed_table(rng, discrete=method == "most_frequent")
        k = rng.choice([1, 2, 3, 5])
        if method == "knn" and knn_ties(as_array(table), k):
            continue
        cases.append(case(table, method, k, header=rng.random() < 0.2))
    OUT.write_text(json.dumps({"seed": SEED, "tables": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} tables to {OUT}")


if __name__ == "__main__":
    main()
