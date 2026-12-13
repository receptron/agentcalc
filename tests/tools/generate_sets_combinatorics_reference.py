# /// script
# requires-python = ">=3.13"
# dependencies = ["numpy==2.5.2", "sympy==1.14.0"]
# ///
"""Reference answers for COMBINATIONS, PERMUTATIONS, CARTESIAN, SETUNION, SETINTERSECT, SETDIFF,
STIRLING2, BELL and CATALAN.

Writes tests/engine/fixtures/sets-combinatorics-reference.json, which tests/engine/test_setsCombinatorics.ts
compares the engine against exactly.
- The lists: itertools.combinations, permutations and product over the items, a row per tuple.
- The sets: numpy's union1d, intersect1d and setdiff1d over number lists, or over text lists in lower
  case (numpy compares text by case, the engine without it, so the fixture keeps to one case).
- The counts: sympy's stirling(n, k), bell(n) and catalan(n); an answer past 2^53 is recorded as #NUM!.
  For n too large for sympy to answer quickly, the identities S(n, n - 1) = C(n, 2) and S(n, n) = S(n, 1) = 1.
- A list longer than the sheet holds is recorded as #NUM! without asking itertools for it.
Regenerate with:  uv run tests/tools/generate_sets_combinatorics_reference.py && yarn prettier --write tests/engine/fixtures/sets-combinatorics-reference.json
"""

import itertools
import json
import math
import random
from pathlib import Path

import numpy as np
from sympy.functions.combinatorial.numbers import bell, catalan, stirling

SEED = 1670
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "sets-combinatorics-reference.json"
SHEET_ROWS = 1_048_576
SHEET_CELLS = 1_048_576
LARGEST_EXACT = 2**53
WORDS = ["apple", "pear", "fig", "kiwi", "plum", "lime", "date", "yuzu", "sloe", "quince"]

rng = random.Random(SEED)
cases = []


def fits(rows, columns):
    return rows <= SHEET_ROWS and rows * columns <= SHEET_CELLS


def items(n, text):
    return rng.sample(WORDS, n) if text else rng.sample(range(-20, 40), n)


def add(formula, lists, expected):
    cases.append({"formula": formula, "lists": lists, "expected": expected})


def listing(name, values, k, count, tuples):
    k_text = "" if k is None else f",{k}"
    expected = [list(row) for row in tuples] if fits(count, k or len(values)) else "#NUM!"
    add(f"={name}(A1:A{len(values)}{k_text})", [values], expected)


for trial in range(30):
    values = items(rng.randint(1, 10), trial % 2 == 1)
    k = rng.randint(1, len(values))
    listing("COMBINATIONS", values, k, math.comb(len(values), k), itertools.combinations(values, k))
    listing("PERMUTATIONS", values, k, math.perm(len(values), k), itertools.permutations(values, k))
    if len(values) <= 7:
        listing("PERMUTATIONS", values, None, math.factorial(len(values)), itertools.permutations(values))

for trial in range(12):
    lists = [items(rng.randint(1, 5), rng.random() < 0.5) for _ in range(rng.randint(1, 4))]
    columns = "ABCD"
    refs = ",".join(f"{columns[i]}1:{columns[i]}{len(lst)}" for i, lst in enumerate(lists))
    add(f"=CARTESIAN({refs})", lists, [list(row) for row in itertools.product(*lists)])

for trial in range(24):
    text = trial % 2 == 1
    pool = WORDS if text else list(range(-6, 12))
    a = [rng.choice(pool) for _ in range(rng.randint(1, 12))]
    b = [rng.choice(pool) for _ in range(rng.randint(1, 12))]
    for name, rule in [("SETUNION", np.union1d), ("SETINTERSECT", np.intersect1d), ("SETDIFF", np.setdiff1d)]:
        result = rule(np.array(a), np.array(b)).tolist()
        add(f"={name}(A1:A{len(a)},B1:B{len(b)})", [a, b], [[v] for v in result] if result else "#CALC!")


def exact(value):
    return int(value) if value <= LARGEST_EXACT else "#NUM!"


for n in range(0, 30):
    for k in range(0, n + 2):
        add(f"=STIRLING2({n},{k})", [], exact(stirling(n, k)))
for n, k in [(60, 2), (54, 2), (55, 2), (100, 98), (1000, 998), (3000, 2997), (70, 68), (300, 296)]:
    add(f"=STIRLING2({n},{k})", [], exact(stirling(n, k)))
# sympy takes too long past a few thousand things; these use S(n, n - 1) = C(n, 2) and S(n, n) = S(n, 1) = 1.
for n in [10**5, 134217728, 134217729, 10**12]:
    add(f"=STIRLING2({n},{n - 1})", [], exact(math.comb(n, 2)))
    add(f"=STIRLING2({n},{n})", [], 1)
    add(f"=STIRLING2({n},1)", [], 1)
for n in range(0, 30):
    add(f"=BELL({n})", [], exact(bell(n)))
for n in range(0, 40):
    add(f"=CATALAN({n})", [], exact(catalan(n)))

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
