# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for TABLE.COMPARE, from pandas itself, over pairs of tables drawn from a fixed seed.

Each pair is an old and a new version of one table: rows removed, added, reordered and edited, value
columns removed, added and put in another order, the key in another column. Keys are one or two
columns, drawn from a pool that sometimes holds blanks (None) and 1 beside "1"; sometimes a key is
repeated on one side, which pandas' merge(validate="one_to_one") refuses and TABLE.COMPARE answers
#VALUE!. Values hold blanks, 1 beside "1", and 0.1 + 0.2 beside 0.3 (floating noise, unequal).

pandas answers both halves: pd.merge(old, new, on=keys, how="outer", indicator=True) gives the rows in
order and which side each is on (left_only is "removed", right_only "added"); DataFrame.compare(
keep_shape=True, result_names=("old", "new")) on the value columns both versions have, over the rows
the merge matched, gives each changed value. The columns one version has alone come first, named once.

pandas documents that an outer merge sorts the keys (numbers, then text, then blanks, as MERGE orders
them). When number and text keys meet and each side's keys are already in order, pandas' sort raises
inside and it falls back to the left keys, then the right ones; such a case keeps the documented order
and says so in "note" (MERGE does the same).

Writes tests/engine/fixtures/table-compare-reference.json, which
tests/engine/test_tableCompareReference.ts compares the engine against exactly.
Regenerate with:  uv run tests/tools/generate_table_compare_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import pandas as pd

SEED = 20261211
CASES = 300
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-compare-reference.json"
KEY_NAMES = ["id", "k2"]
VALUE_NAMES = ["a", "b", "c", "d"]
SMALL_KEY_POOL = [1, 2, 3, "x", "1", None]
LARGE_KEY_POOL = list(range(1, 60)) + ["p", "q", "r", "1"]
VALUES = [0, 1, "1", 3, 7.5, "Ann", "ann", None, 0.1 + 0.2, 0.3, -2]
OLD, NEW = "__old", "__new"


def cell(frame, row, column):
    value = frame.at[row, column]
    return None if pd.isna(value) else value


def rows_of(frame):
    return frame.astype(object).where(frame.notna(), None).values.tolist()


def key_tuples(rng, key_count, count):
    """`count` distinct key tuples (or fewer, when the pool runs out)."""
    pool = rng.choice([SMALL_KEY_POOL, LARGE_KEY_POOL])
    found = []
    for _ in range(count * 4):
        candidate = tuple(rng.choice(pool) for _ in range(key_count))
        if candidate not in found:
            found.append(candidate)
    return found[:count]


def versions(rng, key_count):
    """Old and new: their headers (shuffled) and rows as dicts by name."""
    keys = KEY_NAMES[:key_count]
    old_values = rng.sample(VALUE_NAMES, rng.randint(0, 3))
    new_values = [name for name in old_values if rng.random() < 0.85] + [name for name in VALUE_NAMES if name not in old_values and rng.random() < 0.2]
    tuples = key_tuples(rng, key_count, rng.randint(0, 9))
    old_keys = [t for t in tuples if rng.random() < 0.8]
    new_keys = [t for t in old_keys if rng.random() < 0.8] + [t for t in tuples if t not in old_keys]
    old_rows = [{**dict(zip(keys, t)), **{name: rng.choice(VALUES) for name in old_values}} for t in old_keys]
    by_key = {t: row for t, row in zip(old_keys, old_rows)}
    new_rows = [{**dict(zip(keys, t)), **{name: edited(rng, by_key.get(t, {}), name) for name in new_values}} for t in new_keys]
    rng.shuffle(new_rows)
    return (shuffled(rng, keys + old_values), old_rows), (shuffled(rng, keys + new_values), new_rows)


def edited(rng, old_row, name):
    """A new value: the old one most of the time, when there is one."""
    return old_row[name] if name in old_row and rng.random() < 0.7 else rng.choice(VALUES)


def shuffled(rng, names):
    copy = list(names)
    rng.shuffle(copy)
    return copy


def repeated(rng, rows):
    """The rows with one of them repeated, keys and all."""
    return rows + [dict(rng.choice(rows))] if rows else rows


def frame(header, rows):
    return pd.DataFrame([[row.get(name) for name in header] for row in rows], columns=header, dtype=object)


def changed_rows(merged, keys, shared):
    """Each changed value of the matched rows, by pandas' compare: {merged row: [(column, old, new)]}."""
    both = merged[merged["_merge"] == "both"].reset_index()
    if both.empty or not shared:
        return {}
    old = both[[f"{name}{OLD}" for name in shared]].set_axis(shared, axis=1)
    new = both[[f"{name}{NEW}" for name in shared]].set_axis(shared, axis=1)
    diff = old.compare(new, keep_shape=True, result_names=("old", "new"))
    found = {}
    for at, row in both.iterrows():
        changes = [(name, cell(diff, at, (name, "old")), cell(diff, at, (name, "new"))) for name in shared]
        found[row["index"]] = [(name, o, n) for name, o, n in changes if not (o is None and n is None)]
    return found


def documented_order(key_cells):
    """pandas' documented outer order of a row's keys: numbers, then text by code point, then blanks."""
    return tuple((2, 0) if key is None else (0, key) if isinstance(key, (int, float)) else (1, key) for key in key_cells)


def in_documented_order(blocks):
    """The rows of each merged row, sorted by its keys; and whether pandas had them in another order."""
    ordered = sorted(blocks, key=lambda block: documented_order(block[0]))
    return [row for _keys, rows in ordered for row in rows], ordered != blocks


def answer(old, new, keys):
    """The expected spill (header, the columns one version has alone, then a row per difference), and a note."""
    try:
        merged = pd.merge(old, new, on=keys, how="outer", indicator=True, suffixes=(OLD, NEW), validate="one_to_one")
    except Exception:  # pandas refuses a repeated key: the engine answers #VALUE!
        return "#VALUE!", None
    old_values = [name for name in old.columns if name not in keys]
    new_values = [name for name in new.columns if name not in keys]
    shared = [name for name in old_values if name in new_values]
    blanks = [None] * len(keys)
    rows = [[*keys, "status", "column", "old", "new"]]
    rows += [[*blanks, "removed column", name, None, None] for name in old_values if name not in new_values]
    rows += [[*blanks, "added column", name, None, None] for name in new_values if name not in old_values]
    changes = changed_rows(merged, keys, shared)
    blocks = [merged_rows(merged, at, keys, changes) for at in range(len(merged))]
    differences, reordered = in_documented_order(blocks)
    return rows + differences, "pandas falls back to the left keys then the right ones; the documented sorted order is kept" if reordered else None


def merged_rows(merged, at, keys, changes):
    """A merged row's keys and its rows: removed or added, or one per changed value."""
    key_cells = [cell(merged, at, name) for name in keys]
    side = merged.at[at, "_merge"]
    if side != "both":
        return key_cells, [[*key_cells, "removed" if side == "left_only" else "added", None, None, None]]
    return key_cells, [[*key_cells, "changed", name, o, n] for name, o, n in changes.get(at, [])]


def written_key(rng, keys, old_header, new_header):
    """How the formula writes the key: a header, an array of headers, or a column number both share."""
    if len(keys) == 2:
        return "{" + ",".join(f'"{name}"' for name in keys) + "}"
    at = old_header.index(keys[0])
    if at == new_header.index(keys[0]) and rng.random() < 0.3:
        return str(at + 1)
    return f'"{keys[0]}"'


def case(rng):
    key_count = rng.choice([1, 1, 1, 2])
    keys = KEY_NAMES[:key_count]
    (oh, orows), (nh, nrows) = versions(rng, key_count)
    if rng.random() < 0.08:
        orows = repeated(rng, orows)
    elif rng.random() < 0.08:
        nrows = repeated(rng, nrows)
    old, new = frame(oh, orows), frame(nh, nrows)
    args = written_key(rng, keys, oh, nh) + rng.choice(["", "", ",TRUE"])
    expected, note = answer(old, new, keys)
    each = {"left": [oh, *rows_of(old)], "right": [nh, *rows_of(new)], "args": args, "expected": expected}
    return {**each, "note": note} if note else each


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
