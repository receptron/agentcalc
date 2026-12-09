# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference values for FFT, IFFT and PERIODOGRAM, from numpy.fft.fft, numpy.fft.ifft and
scipy.signal.periodogram.

Writes tests/engine/fixtures/fourier-reference.json, which tests/engine/test_fourier.ts compares the
engine against. Each case's series goes down column A as numbers or, for a complex input, as text
the IM functions read ("3-2.5i"); "expected" is a list of [real, imaginary] per bin for FFT and
IFFT (the engine answers with split TRUE), or [frequency, power] rows for PERIODOGRAM. Lengths
cover 1, powers of two and not (primes included).

Regenerate with:  uv run tests/tools/generate_fourier_reference.py
"""

import json
import random
from pathlib import Path

import numpy as np
from scipy import signal

SEED = 1109
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
LENGTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 15, 16, 17, 31, 32, 50, 64, 97, 100, 128]
# The answer's rounding against the reference, relative to the largest magnitude involved.
TOLERANCE = 1e-12

rng = random.Random(SEED)
cases = []


def complex_text(value):
    re, im = float(value.real), float(value.imag)
    if im == 0:
        return repr(re)
    return f"{repr(re)}{'+' if im > 0 else '-'}{repr(abs(im))}i"


def add(formula, column, expected, scale):
    cases.append({"formula": formula, "column": column, "expected": expected, "tolerance": TOLERANCE * max(1.0, float(scale))})


def add_transform(values, inverse, written):
    n = len(values)
    answer = np.fft.ifft(values) if inverse else np.fft.fft(values)
    # IFFT(values, split) and FFT(values, inverse, split), split TRUE for numbers to compare.
    formula = f"=IFFT(A1:A{n},TRUE)" if inverse else f"=FFT(A1:A{n},FALSE,TRUE)"
    add(formula, written, [[float(z.real), float(z.imag)] for z in answer], np.sum(np.abs(values)))


def add_periodogram(values, fs=None, scaling=None, detrend=None):
    n = len(values)
    arguments = [f"A1:A{n}"]
    options = {}
    if fs is not None or scaling is not None or detrend is not None:
        arguments.append(repr(fs if fs is not None else 1.0))
        options["fs"] = fs if fs is not None else 1.0
    if scaling is not None or detrend is not None:
        arguments.append(f'"{scaling or "density"}"')
        options["scaling"] = scaling or "density"
    if detrend is not None:
        arguments.append(f'"{detrend}"')
        options["detrend"] = False if detrend == "none" else detrend
    frequencies, power = signal.periodogram(np.array(values, dtype=float), **options)
    scale = np.max(power) if power.size else 1.0
    add(f"=PERIODOGRAM({','.join(arguments)})", values, [[float(f), float(p)] for f, p in zip(frequencies, power)], scale)


def series(n):
    return [round(rng.uniform(-10, 10), 6) for _ in range(n)]


# The issue's example.
add_transform([1.0, 2.0, 3.0, 4.0], False, [1.0, 2.0, 3.0, 4.0])

for n in LENGTHS:
    real = series(n)
    add_transform(real, False, real)
    add_transform(real, True, real)
    imaginary = series(n)
    mixed = [complex(a, b) for a, b in zip(real, imaginary)]
    add_transform(mixed, False, [complex_text(z) for z in mixed])
    add_transform(mixed, True, [complex_text(z) for z in mixed])
    add_periodogram(real)
    add_periodogram(real, fs=round(rng.uniform(0.5, 100), 3), scaling="spectrum")
    add_periodogram(real, fs=2.0, scaling="density", detrend="linear")
    add_periodogram(real, fs=1.0, scaling="spectrum", detrend="none")

# A pure tone: its power sits in one bin.
tone = [float(np.sin(2 * np.pi * 5 * k / 64)) for k in range(64)]
add_transform(tone, False, tone)
add_periodogram(tone, fs=64.0)

FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "fourier-reference.json").write_text(json.dumps({"seed": SEED, "numpy": np.__version__, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases")
