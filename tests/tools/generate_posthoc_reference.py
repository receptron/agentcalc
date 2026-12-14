# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "pandas==3.1.2", "pingouin==0.7.0", "scikit-posthocs==0.19.0", "statsmodels==0.15.0"]
# ///
"""Reference tables for GAMESHOWELL.TEST, DUNN.TEST, CONOVER.TEST and NEMENYI.TEST, from pingouin and
scikit-posthocs.

Writes tests/engine/fixtures/posthoc-reference.json, which tests/engine/test_posthoc.ts compares the
engine against. GAMESHOWELL.TEST's rows are pingouin.pairwise_gameshowell's columns A, B, mean_A, mean_B,
diff, se, T, df and pval (the groups numbered 1, 2, … in argument order). DUNN.TEST's and CONOVER.TEST's
pval is scikit-posthocs' posthoc_dunn / posthoc_conover entry for the pair, with each p_adjust; their
diff (the mean rank of group1 less group2's) and statistic follow the library's own formula, written out
here and checked to give its unadjusted p. NEMENYI.TEST's pval is posthoc_nemenyi_friedman's, over a block
matrix whose rows are blocks; its q is √2 times the library's statistic, whose studentized range tail is p.

An empty group, a Games-Howell group of fewer than two values, every value tied (Dunn, Conover), Conover
with no more values than groups or with two groups sharing a mean rank and no rank varying within its group,
are #DIV/0!, each checked to be where the library answers nan or raises; a
Games-Howell pair whose groups both never vary has #DIV/0! for T, df and pval, pingouin's nan. With no rank
varying within its group and every mean rank distinct, Conover's t is #NUM! and its p 0, the library's p
checked below 1e-15.
Regenerate with:  uv run tests/tools/generate_posthoc_reference.py
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import pingouin as pg
import scikit_posthocs as sp
from scipy import stats

SEED = 1725
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIV_ZERO = "#DIV/0!"
NUM = "#NUM!"
ADJUSTMENTS = ["none", "holm", "bonferroni", "fdr_bh", "fdr_by", "sidak", "hommel", "holm-sidak", "simes-hochberg"]

rng = random.Random(SEED)
tables = []


def num(value):
    return repr(float(value))


def ranges(groups):
    return ",".join(f"{LETTERS[i]}1:{LETTERS[i]}{max(len(g), 1)}" for i, g in enumerate(groups))


def pairs(k):
    return [(i, j) for i in range(k) for j in range(i + 1, k)]


def long_frame(groups):
    return pd.DataFrame(
        {"y": [v for g in groups for v in g], "g": [f"g{i:02d}" for i, g in enumerate(groups) for _ in g]}
    )


def add(formula, columns, values):
    tables.append({"formula": formula, "columns": columns, "values": values})


def games_howell(groups):
    # An empty group, or fewer than two, is the engine's own refusal (as ANOVA.TEST's); pingouin would drop it.
    if len(groups) < 2 or any(len(g) == 0 for g in groups):
        return [[DIV_ZERO]]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        result = pg.pairwise_gameshowell(data=long_frame(groups), dv="y", between="g")
    if any(len(g) < 2 for g in groups):
        single = [index for index, (i, j) in enumerate(pairs(len(groups))) if len(groups[i]) < 2 or len(groups[j]) < 2]
        assert all(math.isnan(result.iloc[index]["pval"]) for index in single), groups
        return [[DIV_ZERO]]
    rows = [["A", "B", "mean_A", "mean_B", "diff", "se", "T", "df", "pval"]]
    for index, (i, j) in enumerate(pairs(len(groups))):
        row = result.iloc[index]
        assert row["A"] == f"g{i:02d}" and row["B"] == f"g{j:02d}"
        if row["se"] > 0:
            tail = [num(row["T"]), num(row["df"]), num(row["pval"])]
        else:
            assert math.isnan(row["pval"]) and math.isnan(row["df"]), row
            tail = [DIV_ZERO] * 3
        rows.append([num(i + 1), num(j + 1), num(row["mean_A"]), num(row["mean_B"]), num(row["diff"]), num(row["se"]), *tail])
    return rows


def pooled(groups):
    ranks = stats.rankdata(np.concatenate(groups))
    bounds = np.cumsum([0, *[len(g) for g in groups]])
    split = [ranks[bounds[i] : bounds[i + 1]] for i in range(len(groups))]
    _, counts = np.unique(ranks, return_counts=True)
    return split, len(ranks), float(np.sum(counts**3 - counts))


def dunn_statistics(groups):
    split, n, ties = pooled(groups)
    scale = n * (n + 1) / 12 - ties / (12 * (n - 1))
    if scale <= 0:
        return None
    out = []
    for i, j in pairs(len(groups)):
        diff = split[i].mean() - split[j].mean()
        z = diff / math.sqrt(scale * (1 / len(groups[i]) + 1 / len(groups[j])))
        out.append((diff, z, 2 * stats.norm.sf(abs(z))))
    return out


def conover_statistics(groups):
    """Conover's S²·(n − 1 − H/C)/(n − k) is the ranks' spread within their groups over n − k; summed directly,
    no spread is exactly 0, where the library's formula leaves rounding. With none, a pair whose mean ranks
    differ has an infinite t (#NUM!) and p 0; one whose mean ranks agree, None (the library's nan)."""
    split, n, _ = pooled(groups)
    k = len(groups)
    if n <= k:
        return None
    scale = sum(((s - s.mean()) ** 2).sum() for s in split) / (n - k)
    out = []
    for i, j in pairs(k):
        diff = split[i].mean() - split[j].mean()
        if scale == 0:
            out.append((diff, NUM, 0.0) if diff != 0 else (diff, None, None))
            continue
        t = diff / math.sqrt(scale * (1 / len(groups[i]) + 1 / len(groups[j])))
        out.append((diff, t, 2 * stats.t.sf(abs(t), n - k)))
    return out


def library_refuses(library, frame):
    try:
        answer = library(frame, val_col="y", group_col="g", p_adjust=None).to_numpy()
    except (ValueError, ZeroDivisionError):
        return True
    return bool(np.all(~np.isfinite(answer[~np.eye(len(answer), dtype=bool)])))


def rank_table(groups, header, statistics, library, adjust):
    if len(groups) < 2 or any(len(g) == 0 for g in groups):
        return [[DIV_ZERO]]
    frame = long_frame(groups)
    computed = statistics(groups)
    if computed is None:
        assert library_refuses(library, frame), groups
        return [[DIV_ZERO]]
    raw = library(frame, val_col="y", group_col="g", p_adjust=None).to_numpy()
    if any(p is None for _, _, p in computed):
        assert all(math.isnan(raw[i, j]) for (i, j), (_, _, p) in zip(pairs(len(groups)), computed) if p is None), groups
        return [[DIV_ZERO]]
    adjusted = library(frame, val_col="y", group_col="g", p_adjust=None if adjust == "none" else adjust).to_numpy()
    rows = [["group1", "group2", "diff", header, "pval"]]
    for (i, j), (diff, statistic, p) in zip(pairs(len(groups)), computed):
        if statistic == NUM:
            assert raw[i, j] < 1e-15 and adjusted[i, j] < 1e-15, (groups, raw[i, j])
            rows.append([num(i + 1), num(j + 1), num(diff), NUM, num(0.0)])
            continue
        assert math.isclose(p, raw[i, j], rel_tol=1e-12, abs_tol=1e-300), (p, raw[i, j])
        rows.append([num(i + 1), num(j + 1), num(diff), num(statistic), num(adjusted[i, j])])
    return rows


def nemenyi(blocks):
    n, k = len(blocks), len(blocks[0])
    matrix = sp.posthoc_nemenyi_friedman(np.array(blocks, dtype=float)).to_numpy()
    means = stats.rankdata(np.array(blocks, dtype=float), axis=1).mean(axis=0)
    spread = math.sqrt(k * (k + 1) / (6 * n))
    rows = [["group1", "group2", "diff", "q", "pval"]]
    for i, j in pairs(k):
        diff = means[i] - means[j]
        q = math.sqrt(2) * abs(diff) / spread
        assert math.isclose(stats.studentized_range.sf(q, k, np.inf), matrix[i, j], rel_tol=1e-9, abs_tol=1e-300), (blocks, q, stats.studentized_range.sf(q, k, np.inf), matrix[i, j])
        rows.append([num(i + 1), num(j + 1), num(diff), num(q), num(matrix[i, j])])
    return rows


def sample(size, shift, spread, rounded):
    values = [rng.gauss(shift, spread) for _ in range(size)]
    return [float(round(v)) for v in values] if rounded else [round(v, 3) for v in values]


def random_groups():
    k = rng.randint(2, 6)
    rounded = rng.random() < 0.4
    return [sample(rng.randint(2, 12), rng.uniform(-3, 3), rng.uniform(0.5, 3), rounded) for _ in range(k)]


ISSUE = [[6, 8, 7, 9, 7.5], [4, 5, 3, 6, 2], [9, 14, 10, 12, 15]]
SPECIAL = [
    ISSUE,
    [[1.0, 2.0], [1.0, 2.0]],
    [[5.0, 5.0, 5.0], [5.0, 5.0]],
    [[3.0, 3.0, 3.0], [1.0, 2.0, 4.0], [7.0, 7.0]],
    [[1.0, 2.0, 3.0], [4.0]],
    [[1.0], [4.0], [5.0]],
    [[1.0, 2.0, 3.0], [4.0], [2.5, 6.0]],
    [[1.0, 1.0], [2.0]],
    [[1.0, 1.0], [2.0, 2.0], [3.0, 3.0]],
    [[1.0, 1.0], [1.0, 1.0], [2.0]],
]
GROUP_SETS = SPECIAL + [random_groups() for _ in range(24)]

for groups in GROUP_SETS:
    refs = ranges(groups)
    add(f"=GAMESHOWELL.TEST({refs})", groups, games_howell(groups))
    adjust = rng.choice(ADJUSTMENTS)
    suffix = "" if adjust == "none" and rng.random() < 0.5 else f',"{adjust}"'
    add(f"=DUNN.TEST({refs}{suffix})", groups, rank_table(groups, "z", dunn_statistics, sp.posthoc_dunn, adjust))
    add(f"=CONOVER.TEST({refs}{suffix})", groups, rank_table(groups, "t", conover_statistics, sp.posthoc_conover, adjust))

# Every adjustment on one table for each rank test, where each moves the p values, fdr_tsbh off fdr_bh's.
EVERY_ADJUSTMENT = [[1.0, 2.0, 3.0, 4.0, 5.0], [2.0, 3.5, 4.0, 5.5, 6.5], [3.0, 4.5, 5.0, 6.0, 7.5], [6.0, 7.0, 8.0, 9.0, 10.0]]
for name, header, statistics, library in [
    ("DUNN.TEST", "z", dunn_statistics, sp.posthoc_dunn),
    ("CONOVER.TEST", "t", conover_statistics, sp.posthoc_conover),
]:
    refs = ranges(EVERY_ADJUSTMENT)
    by_method = {adjust: rank_table(EVERY_ADJUSTMENT, header, statistics, library, adjust) for adjust in ADJUSTMENTS[1:] + ["fdr_tsbh"]}
    unadjusted = rank_table(EVERY_ADJUSTMENT, header, statistics, library, "none")
    assert by_method["fdr_tsbh"] != by_method["fdr_bh"], name
    assert not [a for a in by_method if by_method[a] == unadjusted], (name, [a for a in by_method if by_method[a] == unadjusted], unadjusted)
    for adjust, table in by_method.items():
        add(f'={name}({refs},"{adjust}")', EVERY_ADJUSTMENT, table)

BLOCK_SETS = [
    [[1.0, 2.0, 3.0], [2.0, 3.0, 1.0], [1.0, 3.0, 2.0], [1.0, 2.0, 3.0]],
    [[3.0, 1.0]],
    [[5.0, 5.0], [5.0, 5.0]],
]
for _ in range(16):
    k, n = rng.randint(2, 7), rng.randint(2, 15)
    effects = [rng.uniform(-1, 1) for _ in range(k)]
    BLOCK_SETS.append([[round(rng.gauss(e, 1), 2) for e in effects] for _ in range(n)])

for blocks in BLOCK_SETS:
    columns = [[row[t] for row in blocks] for t in range(len(blocks[0]))]
    add(f"=NEMENYI.TEST({ranges(columns)})", columns, nemenyi(blocks))

FIXTURES.joinpath("posthoc-reference.json").write_text(json.dumps({"seed": SEED, "tables": tables}, indent=1) + "\n")
print(f"wrote {len(tables)} tables")
