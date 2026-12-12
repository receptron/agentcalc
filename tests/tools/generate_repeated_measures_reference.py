# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas==3.0.5", "statsmodels==0.15.0"]
# ///
"""Reference answers for ANOVA.RM and MANOVA.

ANOVA.RM: statsmodels' AnovaRM(data, "y", "subj", within=[...]).fit().anova_table for balanced long-format
data with one or two within factors (levels numbers or text, rows shuffled): F Value, Num DF, Den DF and
Pr > F per effect.

MANOVA: statsmodels' MANOVA.from_formula("y1 + ... ~ C(g)", data).mv_test(): the group term's Value, Num DF,
Den DF, F Value and Pr > F for Wilks' lambda, Pillai's trace, the Hotelling-Lawley trace and Roy's greatest
root (groups numbers or text). Where an approximation leaves no denominator degrees of freedom statsmodels
answers an F of 0 and a NaN p; both are written as null, and the engine answers #NUM! there.

Writes tests/engine/fixtures/repeated-measures-reference.json, which tests/engine/test_repeatedMeasures.ts
compares the engine against. Regenerate with:
    uv run tests/tools/generate_repeated_measures_reference.py && yarn format
"""

import json
import math
import random
from pathlib import Path

import pandas as pd
from statsmodels.multivariate.manova import MANOVA
from statsmodels.stats.anova import AnovaRM

SEED = 1599
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "repeated-measures-reference.json"
RM_CASES = 16
MANOVA_CASES = 16
# Few error degrees of freedom (v from p to p + 3) reach the approximations' other branches.
MANOVA_SMALL_CASES = 8
DIGITS = 3
TEXT_LEVELS = [["pre", "Post", "follow"], ["a", "B", "c", "D"], ["left", "right"]]
STATISTICS = ["Wilks' lambda", "Pillai's trace", "Hotelling-Lawley trace", "Roy's greatest root"]
COLUMNS = ["Value", "Num DF", "Den DF", "F Value", "Pr > F"]


def levels(rng: random.Random, count: int) -> list:
    """Level labels: numbers, or text from a fixed list."""
    texts = [names for names in TEXT_LEVELS if len(names) >= count]
    if texts and rng.random() < 0.5:
        return rng.choice(texts)[:count]
    return sorted(rng.sample(range(1, 20), count))


def rm_case(rng: random.Random) -> dict:
    factors = rng.choice([1, 1, 2])
    counts = [rng.choice([2, 3, 4]) for _ in range(factors)]
    subjects = rng.randint(2, 8)
    factor_levels = [levels(rng, count) for count in counts]
    effects = [[rng.uniform(-1, 1) for _ in names] for names in factor_levels]
    rows = []
    for subject in range(subjects):
        shift = rng.gauss(0, 2)
        cells = [[a] for a in range(counts[0])] if factors == 1 else [[a, b] for a in range(counts[0]) for b in range(counts[1])]
        for cell in cells:
            value = shift + sum(effects[f][index] for f, index in enumerate(cell)) + rng.gauss(0, 1)
            rows.append([round(value, DIGITS), f"s{subject + 1}", *[factor_levels[f][index] for f, index in enumerate(cell)]])
    rng.shuffle(rows)
    within = ["fa", "fb"][:factors]
    frame = pd.DataFrame(rows, columns=["y", "subj", *within])
    table = AnovaRM(frame, "y", "subj", within=within).fit().anova_table
    return {
        "kind": "anova_rm",
        "rows": rows,
        "effects": list(table.index),
        "table": [[float(table.loc[name, column]) for column in ["F Value", "Num DF", "Den DF", "Pr > F"]] for name in table.index],
    }


# Two responses in three groups of five rows leave v = p, where the Hotelling-Lawley approximation has no
# denominator degrees of freedom and statsmodels answers NaN.
EDGE_CASE = {"responses": 2, "sizes": [2, 2, 1]}


def group_sizes(rng: random.Random, groups: int, responses: int, small: bool) -> list[int]:
    if not small:
        return [rng.randint(responses + 1, responses + 6) for _ in range(groups)]
    sizes = [1] * groups
    for _ in range(responses + rng.randint(0, 3)):
        sizes[rng.randrange(groups)] += 1
    return sizes


def statistic_row(stat, name: str) -> list[float | None]:
    """A statistic's row; where statsmodels' p is NaN (no denominator degrees of freedom, its F then 0), F and p
    are written as null: the engine answers #NUM! there."""
    row = [float(stat.loc[name, column]) for column in COLUMNS]
    return row[:3] + [None, None] if math.isnan(row[4]) else row


def manova_case(rng: random.Random, small: bool, edge: bool = False) -> dict:
    responses = EDGE_CASE["responses"] if edge else rng.randint(2, 4)
    groups = len(EDGE_CASE["sizes"]) if edge else rng.randint(2, 4)
    names = levels(rng, groups)
    centres = [[rng.uniform(-1, 1) for _ in range(responses)] for _ in names]
    sizes = EDGE_CASE["sizes"] if edge else group_sizes(rng, groups, responses, small)
    rows = []
    for group, name in enumerate(names):
        for _ in range(sizes[group]):
            common = rng.gauss(0, 1)
            rows.append([name, *[round(centres[group][j] + 0.5 * common + rng.gauss(0, 1), DIGITS) for j in range(responses)]])
    rng.shuffle(rows)
    ys = [f"y{j + 1}" for j in range(responses)]
    frame = pd.DataFrame(rows, columns=["g", *ys])
    stat = MANOVA.from_formula(" + ".join(ys) + " ~ C(g)", frame).mv_test().results["C(g)"]["stat"]
    return {
        "kind": "manova",
        "rows": rows,
        "table": [statistic_row(stat, name) for name in STATISTICS],
    }


def main() -> None:
    rng = random.Random(SEED)
    cases = [rm_case(rng) for _ in range(RM_CASES)] + [manova_case(rng, False) for _ in range(MANOVA_CASES)] + [manova_case(rng, True) for _ in range(MANOVA_SMALL_CASES)] + [manova_case(rng, True, True)]
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
