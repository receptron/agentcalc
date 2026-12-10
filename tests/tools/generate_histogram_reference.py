# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy==2.5.2"]
# ///
"""Reference histograms from numpy itself: numpy.histogram(x, bins=..., density=...) for every rule
HISTOGRAM names, for a number of equal bins and for given edges, over columns drawn from a fixed seed
(normal, uniform, skewed with outliers, whole numbers with ties, one distinct value, one or two points,
small and large magnitudes, blanks left out; edges sometimes repeated, past the data or falling), and a
few fixed columns (none, one point, a constant column whose rounding noise asks numpy for too many
bins); and numpy's sum, mean and population standard deviation of float64 arrays of many lengths,
which the bin widths are built on.

Writes tests/engine/fixtures/histogram-reference.json, which tests/engine/test_histogramReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_histogram_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import numpy as np

SEED = 20261210
DATA_CASES = 90
SUM_CASES = 30
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "histogram-reference.json"
RULES = ["auto", "fd", "sturges", "scott", "rice", "sqrt", "doane"]
SCALES = [1, 1, 1, 1e-6, 1e8]
SHAPES = ["normal", "uniform", "skewed", "ties", "constant"]
FIXED = [([None], "none"), ([7.0], "one"), ([1.0, None, 1.0, 2.0], "ties"), ([4.25e-06] * 226, "constant")]


def drawn_number(rng, shape):
    if shape == "normal":
        return rng.gauss(10, 3)
    if shape == "uniform":
        return rng.uniform(-5, 5)
    if shape == "skewed":
        return rng.lognormvariate(0, 1) * (25 if rng.random() < 0.05 else 1)
    if shape == "ties":
        return float(rng.randint(0, 6))
    return 4.25


def drawn_values(rng):
    shape = rng.choice(SHAPES)
    length = rng.choice([1, 2, 3, rng.randint(4, 30), rng.randint(30, 300)])
    scale = rng.choice(SCALES)
    numbers = [drawn_number(rng, shape) * scale for _ in range(length)]
    return [None if rng.random() < 0.1 else number for number in numbers], shape


def given_edges(rng, numbers):
    low, high = (min(numbers), max(numbers)) if numbers else (0.0, 1.0)
    spread = (high - low) or 1.0
    edges = sorted(low - 0.2 * spread + rng.random() * 1.4 * spread for _ in range(rng.randint(2, 7)))
    if rng.random() < 0.3:
        edges.insert(1, edges[0])
    if rng.random() < 0.3 and numbers:
        edges[-1] = high
    if rng.random() < 0.1:
        edges.reverse()
    return edges


def histogram_case(numbers, bins, density):
    try:
        answers, edges = np.histogram(np.array(numbers, dtype=float), bins=bins, density=density)
    except ValueError as error:
        return "#VALUE!" if "monotonically" in str(error) else "#NUM!"
    cells = [float(each) if np.isfinite(each) else "#DIV/0!" for each in answers]
    return {"edges": [float(edge) for edge in edges], "answers": cells}


def data_case(rng, drawn=None):
    values, shape = drawn or drawn_values(rng)
    numbers = [value for value in values if value is not None]
    choices = [*RULES, rng.randint(1, 12), given_edges(rng, numbers)]
    density = rng.random() < 0.3
    answers = [{"bins": bins, "expected": histogram_case(numbers, bins, density)} for bins in choices]
    return {"function": "HISTOGRAM", "shape": shape, "values": values, "density": density, "histograms": answers}


def sum_case(rng):
    length = rng.choice([rng.randint(1, 20), rng.randint(20, 300), rng.randint(300, 1100)])
    values = [rng.uniform(-1, 1) * 10 ** rng.randint(-3, 8) for _ in range(length)]
    array = np.array(values, dtype=float)
    return {"function": "SUM", "values": values, "sum": float(np.sum(array)), "mean": float(np.mean(array)), "std": float(np.std(array))}


def main():
    rng = random.Random(SEED)
    histograms = [data_case(rng, fixed) for fixed in FIXED] + [data_case(rng) for _ in range(DATA_CASES)]
    sums = [sum_case(rng) for _ in range(SUM_CASES)]
    payload = {"seed": SEED, "numpy": np.__version__, "cases": histograms + sums}
    OUT.write_text(json.dumps(payload) + "\n")


if __name__ == "__main__":
    main()
