# /// script
# requires-python = ">=3.12"
# dependencies = ["PyWavelets==1.10.0", "numpy==2.5.2"]
# ///
"""CWT against pywt.cwt (method "conv", precision 12): writes tests/engine/fixtures/cwt-reference.json.

Run: uv run tests/tools/generate_cwt_reference.py && yarn format

Each case holds the arguments as the engine takes them (None where sampling_period is left out) and pywt's
coefficients and frequencies, or "#NUM!" where pywt refuses a scale too small for the wavelet's grid.
"""

import json
from pathlib import Path

import numpy as np
import pywt

SEED = 20261215
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "cwt-reference.json"
CASES = 60
MAX_SCALES = 8
# Scales at the kernel's edges, with a length: the last index of 16·50.06 + 1 samples stays on the grid, which
# shows only past 400 points; 0.0626 keeps two samples and 0.0624 one, which pywt refuses.
EDGE_SCALES = [([50.06], "morl", 500), ([0.0626], "mexh", 50), ([0.0624], "morl", 50)]


def series(rng, n):
    t = np.arange(n)
    tone = rng.uniform(0.5, 3) * np.sin(2 * np.pi * rng.uniform(0.01, 0.45) * t + rng.uniform(0, 6))
    return (tone + rng.normal(0, 1, n) + rng.uniform(-5, 5) + rng.uniform(-0.05, 0.05) * t).round(4)


def scales(rng):
    count = int(rng.integers(1, MAX_SCALES + 1))
    if rng.random() < 0.3:
        return [int(value) for value in rng.integers(1, 40, count)]
    return [round(float(value), 4) for value in np.exp(rng.uniform(np.log(0.05), np.log(60), count))]


def case(rng, fixed=None):
    drawn = (scales(rng), str(rng.choice(["morl", "mexh"])), int(rng.integers(1, 200)))
    chosen, wavelet, length = fixed or drawn
    x = series(rng, length)
    args = {"scales": chosen, "wavelet": wavelet, "sampling_period": None if rng.random() < 0.5 else round(float(rng.uniform(0.001, 5)), 4)}
    each = {"x": x.tolist(), "args": args}
    try:
        coefficients, frequencies = pywt.cwt(x, args["scales"], args["wavelet"], sampling_period=args["sampling_period"] or 1.0)
        each["coefficients"] = coefficients.tolist()
        each["frequencies"] = frequencies.tolist()
    except ValueError:
        each["error"] = "#NUM!"
    return each


def main():
    rng = np.random.default_rng(SEED)
    OUT.write_text(json.dumps({"seed": SEED, "cases": [case(rng) for _ in range(CASES)] + [case(rng, fixed) for fixed in EDGE_SCALES]}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
