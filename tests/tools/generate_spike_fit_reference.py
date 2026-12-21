# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2", "mpmath==1.3.0"]
# ///
"""Reference peaks for DIST.FIT's t and genextreme (#116), from scipy itself.

scipy's fit stops near a maximum, not on it, and on a narrow ridge by genextreme's support end it can stop well short.
Each sample here is fitted by scipy (t.fit / genextreme.fit, with floc when loc is held), or where that fit runs to
another region (the spike, c above 1, or t's normal limit at a huge df) started at the rough point given, then polished
round after round by scipy's Nelder-Mead and Powell in two charts until a round gains nothing: (shape, loc offset, log scale) about
the fit, and for genextreme also its end chart, (c, log of the gap from the nearest value to the support's end, log
scale). "peaks" records the polished loglik and parameters. "spikes" are samples whose polish runs to the floor of the
arithmetic, toward a scale or gap of 0; "rises" records the logliks reached. Each spike also carries "path", a witness
in exact arithmetic (mpmath) past where doubles stop, with the shape held: the loglik as the scale keeps shrinking
about a value, or with loc held above the smallest value as genextreme's end closes on it. It must keep rising; for
each peak where such a path exists it must not.

The samples are written out as numbers, so the test fits exactly these doubles.
Writes tests/engine/fixtures/spike-fit-reference.json, which tests/engine/test_spikePolish.ts compares the engine with.
Regenerate with:  uv run tests/tools/generate_spike_fit_reference.py && yarn format
"""

import json
import math
from pathlib import Path

import mpmath as mp
import numpy as np
import scipy.stats as st
from scipy import optimize

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "spike-fit-reference.json"
FAMILIES = {"t": st.t, "genextreme": st.genextreme}
METHODS = ["Nelder-Mead", "Powell"]
ROUNDS = 8
NELDER_MEAD = {"xatol": 1e-12, "fatol": 1e-14, "maxiter": 20000}
# A round that gains no more than this has settled.
SETTLED = 1e-12
# The witness path: this many steps, each shrinking the scale (from the polished one) or, loc held above the smallest
# value, genextreme's 1 − c·y there (from 2^-PATH_FROM_BITS) by 2^-PATH_STEP_BITS.
PATH_STEPS = 6
PATH_STEP_BITS = 16
PATH_FROM_BITS = 64
mp.mp.dps = 80


def frechet(n: int, a: float) -> list[float]:
    """A Fréchet-shaped sample at its plotting positions: (−log((i + ½)/n))^(−a)."""
    return [(-math.log((i + 0.5) / n)) ** -a for i in range(n)]


# (family, values, held loc, rough start or None for scipy's own fit)
PEAKS = [
    ("genextreme", frechet(50, 6.8), 1.0, None),
    ("genextreme", frechet(40, 6), 1.0, None),
    ("genextreme", frechet(30, 5.224), 1.0, None),
    ("genextreme", frechet(15, 3.1), None, (-3.84, 0.631, 2.34)),
    ("genextreme", frechet(50, 3.9), None, None),
    ("genextreme", [0.0, 1.0], -1e-16, None),
    ("genextreme", [0.0, 1.0], -1e-18, None),
    ("t", [0.0, 1.0], -1e-18, (0.0443, -1e-18, 1.45e-18)),
    ("genextreme", [0.1, 0.2], 0.09999999999999999, (-17.7, 0.09999999999999999, 1.52e-17)),
    ("t", [0.1, 0.2], 0.09999999999999999, (0.0498, 0.09999999999999999, 2.01e-17)),
    # Near Gumbel, where genextreme's end lies far from the data.
    ("genextreme", [0.0, 1.0, 2.0, 3.0, 4.0, 6.64044087], None, None),
]
SPIKES = [
    ("t", [0.0, 1.0, 1 + 1.4678e-11, 1 + 2.9356e-11, 5.0], None, None),
    ("genextreme", [0.0, 1.0], 5e-7, None),
    # Where a polished candidate's charts rise into the spike past what a fit's numbers can hold.
    (
        "genextreme",
        [22.265486353021902, 291.2262891124872, 1967393.2705030306, 0.07931954804060298, 0.03332792850614625, 0.6966163313145829, 0.06505090800049929, 0.10221528821822586],
        None,
        (-5.040005658316147, 0.03498424423742108, 0.008348897611441697),
    ),
    ("genextreme", [-30.708184606302954] * 7 + [0.0, -30.708184606464968], None, (-2.817019139072175, -30.70818460639499, 2.0116371198347226e-10)),
    # Held just above the smallest value: the end closes on it with c held, which no fit can follow far.
    ("genextreme", [0.0, 1.0], 1e-280, (-286.78390420901155, 1e-280, 2.867839042090116e-278)),
    ("genextreme", [0.0, 1.0], 1e-126, (-132.6962335697484, 1e-126, 1.326962335697484e-124)),
    ("genextreme", [0.0, 1.0], 1e-161, (-167.0, 1e-161, 1.6701e-159)),
    # Held where the end's gap below 0 is subnormal: halving it leaves the fit's doubles as they are.
    ("genextreme", [0.0, 1.0], 1e-306, (-317.234374999993, 1e-306, 3.1723437499999306e-304)),
    ("genextreme", [0.0, 1.0], 1e-307, (-319.0, 1e-307, 3.1901e-305)),
    # Where the simplex stalls on the subnormal gap, though halving it still rises.
    ("genextreme", [0.0, 0.001], 9e-306, (-312.424804687494, 9e-306, 2.8118232421874465e-303)),
    ("genextreme", [0.0, 0.001], 2e-308, (-320.0, 2e-308, 6.4002e-306)),
    # A t spike on a repeated value, a few ulps of loc wide, that each round still raises.
    ("t", [0.14667771942404392, 0.14667771942404392, 0.7333885971202196], None, (0.06986058987093163, 0.14667771942404395, 3.460322410573461e-17)),
]


def loglik(family: str, x: np.ndarray, shape: float, loc: float, scale: float) -> float:
    if not (scale > 0 and math.isfinite(scale)):
        return -math.inf
    with np.errstate(all="ignore"):
        total = float(np.sum(FAMILIES[family].logpdf(x, shape, loc=loc, scale=scale)))
    return total if math.isfinite(total) else -math.inf


def exact_t_loglik(values: list[float], df, loc, scale):
    """t's loglik in mpmath."""
    head = mp.loggamma((df + 1) / 2) - mp.loggamma(df / 2) - mp.log(df * mp.pi) / 2 - mp.log(scale)
    return sum(head - (df + 1) / 2 * mp.log1p(((mp.mpf(x) - loc) / scale) ** 2 / df) for x in values)


def exact_extreme_loglik(distances: list, c, gap, scale):
    """genextreme's loglik in mpmath from each value's distance past the nearest one and the end's gap below it:
    1 − c·y is |c|·(distance + gap)/scale, so no loc is formed."""
    bases = [abs(c) * (d + gap) / scale for d in distances]
    return sum(-(b ** (1 / c)) + (1 / c - 1) * mp.log(b) - mp.log(scale) for b in bases)


def witness_path(family: str, values: list[float], held: float | None, fit: tuple) -> list[float] | None:
    """The exact loglik along a spike's path from the fit, shape held. t: the scale shrinks about the fit's loc.
    genextreme with loc free or held on the smallest value: the scale and the end's gap below it shrink together from
    the fit's (where the end sits on that value within rounding, from 1 − c·y of 2^-PATH_FROM_BITS there), 1 − c·y
    held (rising for c below −(n − k)/k). Held above it: the end closes on it, its 1 − c·y shrinking. Held below it:
    no path (None)."""
    shape, loc, scale = (mp.mpf(p) for p in fit)
    shrink = [mp.mpf(2) ** (-PATH_STEP_BITS * k) for k in range(PATH_STEPS)]
    if family == "t":
        return [float(exact_t_loglik(values, shape, loc, scale * f)) for f in shrink]
    least = mp.mpf(min(values))
    if shape >= 0 or (held is not None and held < least):
        return None
    distances = [mp.mpf(x) - least for x in values]
    if held is None or held == least:
        gap = (least - loc) - scale / shape
        gap = gap if gap > 0 else mp.mpf(2) ** -PATH_FROM_BITS * scale / abs(shape)
        return [float(exact_extreme_loglik(distances, shape, gap * f, scale * f)) for f in shrink]
    inside = mp.mpf(held) - least
    gaps = [b * inside / (1 - b) for b in (mp.mpf(2) ** -PATH_FROM_BITS * f for f in shrink)]
    return [float(exact_extreme_loglik(distances, shape, gap, abs(shape) * (inside + gap))) for gap in gaps]


def rising(path: list[float] | None) -> bool:
    return path is not None and all(b > a for a, b in zip(path, path[1:]))


def centred_chart(family: str, fit: tuple, held: float | None):
    """(shape, loc offset in scales, log scale ratio) about the fit; t's df by its log."""
    shape, loc, scale = fit
    to_shape = (lambda v: math.exp(v)) if family == "t" else (lambda v: v)
    start = [math.log(shape) if family == "t" else shape] + ([0.0] if held is None else []) + [0.0]

    def params(v):
        return to_shape(v[0]), held if held is not None else loc + scale * v[1], scale * math.exp(v[-1])

    return params, start


def end_chart(x: np.ndarray, fit: tuple, held: float | None):
    """genextreme's (c, log gap ratio, log scale ratio): the gap from the nearest value to the support's end."""
    c0, loc0, scale0 = fit
    if c0 == 0:
        return None
    side = 1 if c0 < 0 else -1
    nearest = x.min() if c0 < 0 else x.max()
    gap0 = side * (nearest - loc0) + scale0 / abs(c0)
    if not gap0 > 0:
        return None

    def params(v):
        c = v[0]
        if np.sign(c) != np.sign(c0):
            return c, loc0, -1.0
        end = nearest - side * gap0 * math.exp(v[1])
        if held is None:
            scale = scale0 * math.exp(v[2])
            return c, end - scale / c, scale
        return c, held, c * (end - held)

    return params, [c0, 0.0] + ([0.0] if held is None else [])


def polished_round(family: str, x: np.ndarray, fit: tuple, held: float | None) -> tuple:
    """The highest point any method reaches in any chart from the fit."""
    charts = [centred_chart(family, fit, held)]
    if family == "genextreme":
        charts.append(end_chart(x, fit, held))
    best, best_value = fit, loglik(family, x, *fit)
    for chart in filter(None, charts):
        params, start = chart
        for method in METHODS:
            options = NELDER_MEAD if method == "Nelder-Mead" else {}
            found = optimize.minimize(lambda v: -loglik(family, x, *params(v)), start, method=method, options=options)
            if math.isfinite(found.fun) and -found.fun > best_value:
                best, best_value = params(found.x), -found.fun
    return tuple(float(p) for p in best)


def polish(family: str, values: list[float], held: float | None, start: tuple | None) -> tuple[tuple, list[float]]:
    """scipy's fit (or the start given) polished until a round settles, with the loglik after each round."""
    x = np.array(values)
    dist = FAMILIES[family]
    fit = start or tuple(float(p) for p in (dist.fit(x, floc=held) if held is not None else dist.fit(x)))
    rises = [loglik(family, x, *fit)]
    for _ in range(ROUNDS):
        fit = polished_round(family, x, fit, held)
        rises.append(loglik(family, x, *fit))
        if rises[-1] - rises[-2] <= SETTLED:
            break
    return fit, rises


def main() -> None:
    peaks = []
    for family, values, held, start in PEAKS:
        (shape, loc, scale), rises = polish(family, values, held, start)
        assert rises[-1] - rises[-2] <= SETTLED, (family, held, rises)
        assert family == "t" or shape <= 1, (family, held, shape)
        assert not rising(witness_path(family, values, held, (shape, loc, scale))), (family, held)
        peaks.append({"family": family, "values": values, "loc": held, "shape": shape, "fitLoc": loc, "scale": scale, "loglik": rises[-1]})
    spikes = []
    for family, values, held, start in SPIKES:
        fit, rises = polish(family, values, held, start)
        path = witness_path(family, values, held, fit)
        assert rising(path), (family, held, path)
        spikes.append({"family": family, "values": values, "loc": held, "rises": rises, "path": path})
    OUT.write_text(json.dumps({"peaks": peaks, "spikes": spikes}, indent=1, allow_nan=False) + "\n")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
