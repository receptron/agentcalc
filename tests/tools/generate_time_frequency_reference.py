# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2", "PyWavelets==1.10.0"]
# ///
"""SPECTROGRAM (each mode), DWT, IDWT, WAVEDEC and WAVEREC against scipy.signal.spectrogram and PyWavelets: writes
tests/engine/fixtures/time-frequency-reference.json.

Run: uv run tests/tools/generate_time_frequency_reference.py && yarn format

Each case holds the arguments as the engine takes them (None where an argument is left out) and the reference
answer. Cases the reference refuses hold the engine's error instead. Filters lists pywt's four filters per
wavelet, which the engine builds from the decomposition low-pass one.
"""

import json
import warnings
from pathlib import Path

import numpy as np
import pywt
from scipy import signal

SEED = 20261214
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "time-frequency-reference.json"
WINDOWS = ["hann", "hamming", "blackman", "boxcar", "triang", "flattop"]
DETRENDS = {"constant": "constant", "linear": "linear", "none": False}
WAVELETS = ["haar"] + [f"db{n}" for n in range(1, 11)] + [f"sym{n}" for n in range(2, 11)] + [f"coif{n}" for n in range(1, 6)]
SPECTROGRAMS = 30
TRANSFORMS = 40
MODES = ["complex", "magnitude", "angle", "phase"]
MODE_ROUNDS = 6
UNWRAPS = 20


def series(rng, n):
    t = np.arange(n)
    tone = rng.uniform(0.5, 3) * np.sin(2 * np.pi * rng.uniform(0.01, 0.45) * t + rng.uniform(0, 6))
    return (tone + rng.normal(0, 1, n) + rng.uniform(-5, 5) + rng.uniform(-0.05, 0.05) * t).round(4)


def segment_args(rng, n):
    """fs, nperseg, noverlap, window, detrend, scaling: None where the engine's argument is left out."""
    nperseg = None if rng.random() < 0.3 else int(rng.integers(1, n + 1))
    used = nperseg if nperseg is not None else min(256, n)
    noverlap = None if rng.random() < 0.4 else int(rng.integers(0, used))
    roll = rng.random()
    window = None if roll < 0.4 else round(float(rng.uniform(0, 12)), 3) if roll < 0.5 else str(rng.choice(WINDOWS))
    return {
        "fs": None if rng.random() < 0.3 else round(float(rng.uniform(0.5, 500)), 3),
        "nperseg": nperseg,
        "noverlap": noverlap,
        "window": window,
        "detrend": None if rng.random() < 0.3 else str(rng.choice(list(DETRENDS))),
        "scaling": None if rng.random() < 0.3 else str(rng.choice(["density", "spectrum"])),
    }


def scipy_kwargs(args):
    window = args["window"]
    kwargs = {"detrend": DETRENDS[args["detrend"] or "constant"], "scaling": args["scaling"] or "density"}
    if window is not None:
        kwargs["window"] = ("kaiser", window) if isinstance(window, float) else window
    for key in ["fs", "nperseg", "noverlap"]:
        if args[key] is not None:
            kwargs[key] = args[key]
    return kwargs


def spectrogram_cases(rng):
    cases = []
    for _ in range(SPECTROGRAMS):
        n = int(rng.integers(1, 400))
        x = series(rng, n)
        args = segment_args(rng, n)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            f, t, sxx = signal.spectrogram(x, mode="psd", **scipy_kwargs(args))
        cases.append({"function": "SPECTROGRAM", "x": x.tolist(), "args": args, "frequencies": f.tolist(), "times": t.tolist(), "power": sxx.tolist()})
    return cases


def mode_case(rng, mode):
    n = int(rng.integers(2, 400))
    x = series(rng, n)
    args = segment_args(rng, n)
    if mode in ("angle", "phase"):
        # A detrended segment's 0 Hz bin is rounding residue, whose angle is 0 or π by its sign alone.
        args["detrend"] = "none"
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        f, t, sxx = signal.spectrogram(x, mode=mode, **scipy_kwargs(args))
    values = {"re": sxx.real.tolist(), "im": sxx.imag.tolist()} if mode == "complex" else {"values": sxx.tolist()}
    return {"function": "SPECTROGRAM", "mode": mode, "x": x.tolist(), "args": args, "frequencies": f.tolist(), "times": t.tolist(), **values}


def mode_cases():
    """The other modes, drawn from their own stream so the psd cases above stay as they were."""
    rng = np.random.default_rng(SEED + 1)
    return [mode_case(rng, mode) for _ in range(MODE_ROUNDS) for mode in MODES]


def wavelet_cases(rng):
    cases = []
    for _ in range(TRANSFORMS):
        name = str(rng.choice(WAVELETS))
        n = int(rng.integers(1, 200))
        x = series(rng, n)
        a, d = pywt.dwt(x, name, mode="symmetric")
        cases.append({"function": "DWT", "x": x.tolist(), "wavelet": name, "approximation": a.tolist(), "detail": d.tolist()})
        half = int(rng.integers(1, 100))
        ca, cd = series(rng, half), series(rng, half)
        try:
            cases.append({"function": "IDWT", "approximation": ca.tolist(), "detail": cd.tolist(), "wavelet": name, "values": pywt.idwt(ca, cd, name, mode="symmetric").tolist()})
        except ValueError:
            cases.append({"function": "IDWT", "approximation": ca.tolist(), "detail": cd.tolist(), "wavelet": name, "error": "#NUM!"})
        top = pywt.dwt_max_level(n, pywt.Wavelet(name).dec_len)
        level = None if rng.random() < 0.4 else int(rng.integers(0, top + 3))
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            coefficients = pywt.wavedec(x, name, mode="symmetric", level=level)
        arrays = [array.tolist() for array in coefficients]
        cases.append({"function": "WAVEDEC", "x": x.tolist(), "wavelet": name, "level": level, "arrays": arrays})
        cases.append({"function": "WAVEREC", "arrays": arrays, "wavelet": name, "values": pywt.waverec(coefficients, name, mode="symmetric").tolist()})
    return cases


def filters():
    return {name: {key: list(getattr(pywt.Wavelet(name), key)) for key in ["dec_lo", "dec_hi", "rec_lo", "rec_hi"]} for name in WAVELETS}


def unwraps():
    """numpy.unwrap on its edges (nothing, one phase, jumps of exactly π and 2π, a jump landing on −π) and on
    random phases far apart."""
    pi = np.pi
    rng = np.random.default_rng(SEED + 2)
    edges = [[], [2.5], [0, pi, 0, -pi], [0, 2 * pi, 4 * pi], [0, 3 * pi, -3 * pi], [3.0, -3.0, 3.0], [pi, -pi]]
    drawn = [rng.uniform(-20, 20, int(rng.integers(2, 30))).tolist() for _ in range(UNWRAPS)]
    return [{"phases": list(map(float, p)), "unwrapped": np.unwrap(np.array(p, dtype=float)).tolist()} for p in edges + drawn]


def main():
    rng = np.random.default_rng(SEED)
    cases = spectrogram_cases(rng) + wavelet_cases(rng) + mode_cases()
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases, "filters": filters(), "unwraps": unwraps()}) + "\n")


if __name__ == "__main__":
    main()
