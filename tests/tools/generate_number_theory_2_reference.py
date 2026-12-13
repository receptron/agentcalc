# /// script
# requires-python = ">=3.12"
# dependencies = ["sympy==1.14.0"]
# ///
"""Write reference answers for tests/engine/test_numberTheory2.ts.

SymPy 1.14.0 misses some logarithms with a non-unit base. For example,
discrete_log(749402, 225418, 375528) raises "Log does not exist", but
375528**117560 % 749402 == 225418 and no smaller exponent works.
Use exhaustive multiplication for n <= 10**6 and report disagreements.

Regenerate with uv run tests/tools/generate_number_theory_2_reference.py then yarn format.
"""

import json
import random
from math import gcd, lcm
from pathlib import Path

from sympy import (
    divisor_sigma, divisors, fibonacci, jacobi_symbol, lucas, mobius,
    npartitions, primepi, primitive_root,
)
from sympy.ntheory import discrete_log
from sympy.ntheory.modular import crt

SEED = 1749
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "number-theory-2-reference.json"
EXACT = 2**53
PRIMEPI_LIMIT = 10**11
CASES_PER_FUNCTION = 100
BRUTE_FORCE_LIMIT = 10**6
rng = random.Random(SEED)


def written(n):
    if isinstance(n, list):
        return [written(value) for value in n]
    return n if abs(n) <= EXACT else str(n)


def answer(n):
    return int(n) if abs(n) <= EXACT else "#NUM!"


def divisor_rows(n):
    return [[answer(d)] for d in divisors(n)] or "#CALC!"


def sigma(n, k=1):
    return "#NUM!" if n < 1 or k < 0 else answer(divisor_sigma(n, k))


def root(n):
    if n < 2:
        return "#NUM!"
    g = primitive_root(n, smallest=True)
    return "#N/A" if g is None else answer(g)


def simultaneous(remainders, moduli):
    if not moduli or len(remainders) != len(moduli):
        return "#VALUE!"
    if min(moduli) < 1:
        return "#NUM!"
    result = crt(moduli, remainders)
    # The common period can be smaller than the product returned by crt.
    return "#N/A" if result is None else answer(result[0] % lcm(*moduli))


def sympy_logarithm(a, b, n):
    if n < 1:
        return "#NUM!"
    try:
        return answer(discrete_log(n, a, b))
    except ValueError as error:
        if "Log does not exist" in str(error):
            return "#N/A"
        if n <= BRUTE_FORCE_LIMIT and gcd(b, n) > 1 and "invertible" in str(error):
            return None
        raise


def logarithm(a, b, n):
    if not 1 <= n <= BRUTE_FORCE_LIMIT:
        return sympy_logarithm(a, b, n)
    # Among n + 1 powers a residue repeats, after which the sequence cycles.
    value = 1 % n
    target = a % n
    for x in range(n + 1):
        if value == target:
            return x
        value = value * b % n
    return "#N/A"


def nonunit_logs():
    # Keep the other functions' seeded draws unchanged.
    draws = random.Random(SEED)
    for i in range(30):
        n = 2 * draws.randint(2, BRUTE_FORCE_LIMIT // 2)
        b = 2 * draws.randrange(1, n // 2)
        a = draws.randrange(n) if i % 2 else pow(b, draws.randrange(n), n)
        yield [a, b, n]


def integer():
    return rng.choice([rng.randint(-5, 5000), rng.getrandbits(rng.randint(1, 53))])


def congruences():
    moduli = [rng.randint(1, 500) for _ in range(rng.randint(2, 5))]
    x = rng.randint(-EXACT, EXACT)
    if rng.choice([True, False]):
        return [[x % m for m in moduli], moduli]
    return [[rng.randint(-500, 500) for _ in moduli], moduli]


def log_args():
    # Small moduli exercise SymPy's trial multiplication even for nonunits.
    n = rng.randint(2, 900)
    b = rng.randrange(n)
    a = rng.choice([rng.randrange(n), pow(b, rng.randrange(n), n)])
    return [a, b, n]


def unary(values):
    return [[n] for n in values]


SMALL = [-7, -1, 0, 1, 2, 3, 4, 8, 9, 14, 15, 18, 25, 50, 81, 97]
LARGE = [2**31 - 1, 3**30, 2 * 3**30, EXACT - 1, EXACT]
COMMON = unary(SMALL + LARGE)
RULES = {
    "DIVISORS": (divisor_rows, COMMON + [[-36], [EXACT + 1]], lambda: [integer()]),
    "DIVISORSIGMA": (sigma, COMMON + [[2, 52], [2, 53], [6, -1], [1, 0], [36, 0]],
                     lambda: [integer(), rng.randint(0, 5)]),
    "MOBIUS": (lambda n: answer(mobius(n)) if n >= 1 else "#NUM!", COMMON, lambda: [integer()]),
    "PRIMEPI": (lambda n: answer(primepi(n)) if n <= PRIMEPI_LIMIT else "#NUM!",
                unary(SMALL + [10**8, 10**9, 10**10, PRIMEPI_LIMIT + 1, EXACT]),
                lambda: [rng.randint(0, 10**7)]),
    "PRIMITIVEROOT": (root, COMMON, lambda: [integer()]),
    "JACOBISYMBOL": (lambda m, n: answer(jacobi_symbol(m, n)) if n > 0 and n % 2 else "#NUM!",
                     [[-3, n] for n in SMALL + LARGE], lambda: [rng.randint(-EXACT, EXACT), integer() | 1]),
    "CRT": (simultaneous, [
        [[2, 3, 2], [3, 5, 7]], [[2, 4], [6, 8]], [[2, 3], [6, 8]], [[-1, 2], [3, 3]],
        [[1], [0]], [[1], [-1]], [[2], [3, 5]], [[1], [1]],
        [[-1, -1], [EXACT, 3]], [[0, EXACT % 3], [EXACT, 3]],
    ], congruences),
    "DISCRETELOG": (logarithm, [
        [0, 2, 8], [4, 2, 12], [3, 2, 8], [3, 4, 7], [1, 0, 7], [0, 0, 7],
        [1, 2, 0], [2, 3, -1], [0, 2, 1], [-1, -2, 11], [pow(3, 1234567, EXACT), 3, EXACT],
    ], log_args),
    "FIBONACCI": (lambda n: answer(fibonacci(n)) if abs(n) <= 79 else "#NUM!",
                  unary(SMALL + [-79, -78, 78, 79, EXACT]), lambda: [rng.randint(-90, 90)]),
    "LUCAS": (lambda n: answer(lucas(n)) if abs(n) <= 77 else "#NUM!",
              unary(SMALL + [-77, -76, 76, 77, EXACT]), lambda: [rng.randint(-90, 90)]),
    "PARTITIONS": (lambda n: answer(npartitions(n)) if n <= 300 else "#NUM!",
                   unary(SMALL + [298, 299, 300, EXACT]), lambda: [rng.randint(-5, 310)]),
}


def main():
    cases = []
    disagreements = 0
    for name, (rule, fixed, draw) in RULES.items():
        inputs = fixed + [draw() for _ in range(CASES_PER_FUNCTION - len(fixed))]
        if name == "DISCRETELOG":
            inputs.append([225418, 375528, 749402])
            inputs.extend(nonunit_logs())
        for args in inputs:
            expected = rule(*args)
            if name == "DISCRETELOG" and 1 <= args[2] <= BRUTE_FORCE_LIMIT:
                disagreements += expected != sympy_logarithm(*args)
            cases.append({"function": name, "args": written(args), "expected": expected})
    OUT.write_text(json.dumps({"seed": SEED, "sympy": "1.14.0", "cases": cases}, indent=1) + "\n")
    print(f"DISCRETELOG disagreements with SymPy 1.14.0: {disagreements}")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
