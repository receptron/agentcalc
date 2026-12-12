# /// script
# requires-python = ">=3.12"
# dependencies = ["sympy==1.14.0"]
# ///
"""Reference answers for ISPRIME, FACTORINT, PRIMES, NEXTPRIME, TOTIENT, MODPOW, MODINV and RATIONAL,
from sympy 1.14.0 (isprime, factorint, primerange, nextprime, totient) and Python itself
(pow(base, exp, mod), pow(a, -1, m), fractions.Fraction(x).limit_denominator).

Writes tests/engine/fixtures/number-theory-reference.json, which tests/engine/test_numberTheory.ts
compares the engine against. Each case is the function's arguments and its answer: an integer up to
2**53 as a number, a larger one as digit text (as the engine writes it), a table as rows, and "#NUM!"
where sympy or Python refuses (ValueError) or the function's domain ends. Arguments past 2**53 are
digit text, as a sheet would give them.
Regenerate with:  uv run tests/tools/generate_number_theory_reference.py  (then `yarn format`).
"""

import json
import random
from fractions import Fraction
from pathlib import Path

from sympy import factorint, isprime, nextprime, primerange, totient

SEED = 1601
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "number-theory-reference.json"
EXACT = 2**53
LARGEST = 2**64 - 1
CASES_PER_FUNCTION = 120

rng = random.Random(SEED)


def written(n):
    """An integer as a sheet holds it: a number up to 2**53, digit text past it."""
    return n if abs(n) <= EXACT else str(n)


def integer(top_bits=64):
    """An integer of a random size up to top_bits bits, small sizes as likely as large."""
    bits = rng.randint(1, top_bits)
    return rng.getrandbits(bits) | (1 << (bits - 1))


def semiprime():
    """A product of two primes of similar size below 2**64, the hard case for factoring."""
    bits = rng.randint(8, 32)
    return nextprime(rng.getrandbits(bits)) * nextprime(rng.getrandbits(bits))


def checked_integer():
    n = rng.choice([integer, integer, semiprime])()
    return min(n, LARGEST)


def isprime_case():
    n = rng.choice([checked_integer, lambda: nextprime(integer(63)), lambda: rng.randint(-5, 200)])()
    return [written(n)], "#NUM!" if n < 0 else bool(isprime(n))


def factorint_case():
    n = rng.choice([checked_integer, lambda: rng.randint(1, 5000)])()
    return [written(n)], [[written(p), e] for p, e in sorted(factorint(n).items())] if n > 1 else "#CALC!"


def primes_case():
    lower = rng.choice([rng.randint(-10, 1000), integer(63)])
    upper = lower + rng.randint(-5, 3000)
    primes = list(primerange(max(lower, 2), upper + 1))
    return [written(lower), written(upper)], [[written(p)] for p in primes] if primes else "#CALC!"


def nextprime_case():
    n = rng.choice([checked_integer, lambda: rng.randint(-10, 200)])()
    return [written(n)], written(int(nextprime(n)))


def totient_case():
    n = rng.choice([checked_integer, lambda: rng.randint(-3, 5000)])()
    return [written(n)], written(int(totient(n))) if n >= 1 else "#NUM!"


def python_pow(*args):
    try:
        return written(pow(*args))
    except ValueError:
        return "#NUM!"


def modpow_case():
    base = rng.choice([checked_integer, lambda: rng.randint(-50, 50)])()
    exponent = rng.choice([checked_integer, lambda: rng.randint(-20, 20)])()
    modulus = rng.choice([checked_integer, lambda: rng.randint(-3, 100)])()
    answer = python_pow(base, exponent, modulus) if modulus >= 1 else "#NUM!"
    return [written(base), written(exponent), written(modulus)], answer


def modinv_case():
    a = rng.choice([checked_integer, lambda: rng.randint(-50, 50)])()
    modulus = rng.choice([checked_integer, lambda: rng.randint(-3, 100)])()
    return [written(a), written(modulus)], python_pow(a, -1, modulus) if modulus >= 1 else "#NUM!"


def rational_case():
    x = rng.choice([lambda: rng.uniform(-10, 10), lambda: rng.uniform(-1e6, 1e6), lambda: rng.random() * 10.0 ** rng.randint(-20, 20)])()
    bound = rng.choice([None, rng.randint(1, 20), rng.randint(1, 10**4), integer(40)])
    part = rng.choice(["text", "numerator", "denominator"])
    fraction = Fraction(x).limit_denominator(bound if bound is not None else 1_000_000)
    answer = str(fraction) if part == "text" else written(getattr(fraction, part))
    return [x, "" if bound is None else written(bound), part], answer


DRAWS = {
    "ISPRIME": isprime_case,
    "FACTORINT": factorint_case,
    "PRIMES": primes_case,
    "NEXTPRIME": nextprime_case,
    "TOTIENT": totient_case,
    "MODPOW": modpow_case,
    "MODINV": modinv_case,
    "RATIONAL": rational_case,
}


def main():
    cases = []
    for name, draw in DRAWS.items():
        for _ in range(CASES_PER_FUNCTION):
            args, expected = draw()
            cases.append({"function": name, "args": args, "expected": expected})
    OUT.write_text(json.dumps({"seed": SEED, "sympy": "1.14.0", "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
