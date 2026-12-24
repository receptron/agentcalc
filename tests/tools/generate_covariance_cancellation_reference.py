# /// script
# requires-python = ">=3.11"
# ///
"""Exact sandwich covariances where a small variance sits beside larger terms that cancel.

Each case is a design of cell dummies (a constant, then 0/1 columns and their product) and residuals, a few of them
far smaller than the rest, in two or three clusters. The covariances are computed in exact rationals: HC0-HC3,
CRV1 (G/(G - 1)·(n - 1)/(n - k)) and Newey-West with one lag and n/(n - k), as statsmodels defines them. Only the
diagonal is stored, as a float rounded once.

The weighted cases are WLS fits of y on the same cell dummies with positive weights: the weighted least-squares
coefficients are solved exactly, and the sandwich is statsmodels' on the whitened fit, its scores wᵢ·xᵢ·eᵢ over
XᵀWX and its leverages wᵢ·xᵢᵀ(XᵀWX)⁻¹xᵢ, with eᵢ the unwhitened residual.

The panel cases are PanelOLS fits with entity effects, period effects or both: y and the regressors are projected off
the effects' indicators in exact rationals, and the robust and entity-clustered sandwiches of the within fit are scaled
by n/(n - k - the effects' df count), the count dropped for clusters that nest the one effect, as linearmodels' debiased
fit; with both effects the count is entities + periods - 1 however many parts the panel falls into.

The IV cases are IV2SLS fits, a constant and maybe an exogenous regressor beside one endogenous one and one or two
excluded instruments: the projections and the structural residuals are exact rationals, and the robust and clustered
sandwiches are linearmodels' at debiased=False, with no scale.

Writes tests/engine/fixtures/covariance-cancellation-reference.json, read by tests/engine/test_covarianceCancellation.ts.
Regenerate with:  python3 tests/tools/generate_covariance_cancellation_reference.py && yarn format
"""

import json
import random
from fractions import Fraction
from pathlib import Path

SEED = 525
CASES = 40
WEIGHTED_CASES = 30
PANEL_CASES = 30
# Entity effects (clustered by entity, nested), period effects and both.
PANEL_EFFECTS = ["entity", "time", "both"]
PANEL_ENTITIES = (3, 5)
PANEL_PERIODS = 3
PANEL_CURVE = [1, -2, 1]
PANEL_TENTH = 0.1
# Panels that fall apart into this many parts, with both effects.
PANEL_BLOCKS = 2
PANEL_SPLIT_CASES = 5
IV_CASES = 30
IV_CLUSTERS = (3, 5)
# Variants: whether an exogenous regressor sits beside the constant, and the count of excluded instruments.
IV_VARIANTS = [(False, 1), (True, 1), (False, 2), (True, 2)]
# Weights whose square roots are not doubles, beside some that are.
WEIGHT_CHOICES = [1, 2, 3, 5, 0.1, 7.5]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "covariance-cancellation-reference.json"
# The issue's case: cells (treated, post) repeated in two clusters, y = 1 ± [e, 2, 3, 4].
ISSUE_SMALL = 2.0**-30


def transpose(a):
    return [list(row) for row in zip(*a)]


def product(a, b):
    return [[sum(a[i][t] * b[t][j] for t in range(len(b))) for j in range(len(b[0]))] for i in range(len(a))]


def inverse(m):
    size = len(m)
    rows = [row[:] + [Fraction(int(i == j)) for j in range(size)] for i, row in enumerate(m)]
    for col in range(size):
        pivot = next((r for r in range(col, size) if rows[r][col] != 0), None)
        if pivot is None:
            return None
        rows[col], rows[pivot] = rows[pivot], rows[col]
        lead = rows[col][col]
        rows[col] = [v / lead for v in rows[col]]
        for r in range(size):
            if r != col and rows[r][col] != 0:
                factor = rows[r][col]
                rows[r] = [a - factor * b for a, b in zip(rows[r], rows[col])]
    return [row[size:] for row in rows]


def sandwich(bread, middle):
    return product(product(bread, middle), bread)


def outer_sum(vectors, weights, size):
    return [[sum(w * v[a] * v[b] for v, w in zip(vectors, weights)) for b in range(size)] for a in range(size)]


def covariances(columns, residuals, groups, weights=None):
    xs = transpose([[Fraction(v) for v in col] for col in columns])
    es = [Fraction(v) for v in residuals]
    ws = [Fraction(v) for v in weights] if weights else [Fraction(1)] * len(xs)
    n, k = len(xs), len(columns)
    bread = inverse([[sum(w * x[a] * x[b] for x, w in zip(xs, ws)) for b in range(k)] for a in range(k)])
    if bread is None:
        return None
    hats = [w * sum(x[a] * bread[a][b] * x[b] for a in range(k) for b in range(k)) for x, w in zip(xs, ws)]
    if any(h == 1 for h in hats):
        return None
    # The whitened rows √w·x times the whitened residuals √w·e are w·x·e, so √w never appears.
    xs = [[w * v for v in x] for x, w in zip(xs, ws)]
    squares = [e * e for e in es]
    weights = {
        "hc0": squares,
        "hc1": [s * n / (n - k) for s in squares],
        "hc2": [s / (1 - h) for s, h in zip(squares, hats)],
        "hc3": [s / (1 - h) ** 2 for s, h in zip(squares, hats)],
    }
    found = {name: sandwich(bread, outer_sum(xs, w, k)) for name, w in weights.items()}
    labels = sorted(set(groups))
    sums = [[sum(x[a] * e for x, e, g in zip(xs, es, groups) if g == label) for a in range(k)] for label in labels]
    clusters = len(labels)
    found["cluster"] = [[v * Fraction(clusters, clusters - 1) * Fraction(n - 1, n - k) for v in row] for row in sandwich(bread, outer_sum(sums, [1] * clusters, k))]
    scores = [[x[a] * e for a in range(k)] for x, e in zip(xs, es)]
    middle = outer_sum(scores, [1] * n, k)
    lagged = [[sum(scores[i][a] * scores[i - 1][b] + scores[i - 1][a] * scores[i][b] for i in range(1, n)) for b in range(k)] for a in range(k)]
    middle = [[m + Fraction(1, 2) * l for m, l in zip(mrow, lrow)] for mrow, lrow in zip(middle, lagged)]
    found["hac"] = [[v * Fraction(n, n - k) for v in row] for row in sandwich(bread, middle)]
    return {name: [float(m[j][j]) for j in range(k)] for name, m in found.items()}


def issue_case():
    cells = [(0, 0), (1, 0), (0, 1), (1, 1)]
    offsets = [ISSUE_SMALL, 2, 3, 4]
    rows = [(g, cell, (1 if g == 0 else -1) * off) for g in (0, 1) for cell, off in zip(cells, offsets)]
    columns = [[1] * 8, [c[0] for _, c, _ in rows], [c[1] for _, c, _ in rows], [c[0] * c[1] for _, c, _ in rows]]
    return columns, [e for _, _, e in rows], [g for g, _, _ in rows]


def drawn_case(rng):
    repeats = rng.randint(2, 4)
    cells = [(t, p) for t in (0, 1) for p in (0, 1)]
    rows = [cell for _ in range(repeats) for cell in cells]
    columns = [[1] * len(rows), [t for t, _ in rows], [p for _, p in rows], [t * p for t, p in rows]]
    residuals = [rng.choice([-1, 1]) * (2.0 ** -rng.randint(20, 60) if rng.random() < 0.4 else rng.randint(1, 9)) for _ in rows]
    groups = [i // len(cells) % rng.randint(2, 3) for i in range(len(rows))]
    return columns, residuals, groups


def weighted_residuals(columns, ys, weights):
    """y less its exact weighted least-squares fit on the columns, or None where XᵀWX is singular."""
    xs = transpose([[Fraction(v) for v in col] for col in columns])
    ws = [Fraction(w) for w in weights]
    k = len(columns)
    bread = inverse([[sum(w * x[a] * x[b] for x, w in zip(xs, ws)) for b in range(k)] for a in range(k)])
    if bread is None:
        return None
    moments = [sum(w * x[a] * Fraction(y) for x, w, y in zip(xs, ws, ys)) for a in range(k)]
    beta = [sum(bread[a][b] * moments[b] for b in range(k)) for a in range(k)]
    return [Fraction(y) - sum(x[a] * beta[a] for a in range(k)) for x, y in zip(xs, ys)]


def weighted_case(rng, issue):
    """y about cell means 1, 2, 3, 4 off by the drawn residuals (the issue's in its own case), with drawn weights."""
    columns, residuals, groups = issue_case() if issue else drawn_case(rng)
    means = [1 + col[1] + 2 * col[2] for col in transpose(columns)]
    ys = [m + e for m, e in zip(means, residuals)]
    return columns, ys, [rng.choice(WEIGHT_CHOICES) for _ in ys], groups


def weighted_cases(rng):
    cases = []
    for index in range(WEIGHTED_CASES):
        columns, ys, weights, groups = weighted_case(rng, index == 0)
        residuals = weighted_residuals(columns, ys, weights)
        found = None if residuals is None or len(set(groups)) < 2 else covariances(columns, residuals, groups, weights)
        if found is not None:
            cases.append({"columns": columns, "ys": ys, "weights": weights, "groups": groups, "diagonals": found})
    return cases


def indicators(labels, count, skip=()):
    return [[Fraction(int(label == value)) for label in labels] for value in range(count) if value not in skip]


def projected_out(dummies, v):
    """v less its exact least-squares projection on the dummies, which have full rank."""
    k = len(dummies)
    gram = inverse([[sum(a * b for a, b in zip(dummies[r], dummies[c])) for c in range(k)] for r in range(k)])
    moments = [sum(a * Fraction(b) for a, b in zip(d, v)) for d in dummies]
    shares = [sum(gram[r][c] * moments[c] for c in range(k)) for r in range(k)]
    return [Fraction(b) - sum(shares[r] * dummies[r][i] for r in range(k)) for i, b in enumerate(v)]


def first_periods(entities, times):
    """The first period of each part of the panel that entities and periods joined by observations make."""
    parents = {}

    def root(node):
        while parents.setdefault(node, node) != node:
            node = parents[node]
        return node

    for e, t in zip(entities, times):
        parents[root(("e", e))] = root(("t", t))
    seen, first = set(), set()
    for t in sorted(set(times)):
        if root(("t", t)) not in seen:
            seen.add(root(("t", t)))
            first.add(t)
    return first


def panel_dummies(entities, times, effects):
    """The effects' indicators and linearmodels' count of them for the degrees of freedom; with both, each part's first
    period left out, as their indicators sum to its entities', though the count is entities + periods - 1 however
    many parts there are."""
    entity_count, time_count = max(entities) + 1, max(times) + 1
    if effects == "entity":
        return indicators(entities, entity_count), entity_count
    if effects == "time":
        return indicators(times, time_count), time_count
    skip = first_periods(entities, times)
    return indicators(entities, entity_count) + indicators(times, time_count, skip=skip), entity_count + time_count - 1


def within_fit(columns, ys, dummies):
    within = [projected_out(dummies, column) for column in columns]
    target = projected_out(dummies, ys)
    k = len(within)
    bread = inverse([[sum(a * b for a, b in zip(within[r], within[c])) for c in range(k)] for r in range(k)])
    if bread is None:
        return None
    moments = [sum(a * b for a, b in zip(column, target)) for column in within]
    beta = [sum(bread[r][c] * moments[c] for c in range(k)) for r in range(k)]
    residuals = [t - sum(beta[r] * within[r][i] for r in range(k)) for i, t in enumerate(target)]
    return within, residuals, bread


def panel_diagonals(within, residuals, bread, entities, extra):
    """linearmodels' debiased robust and entity-clustered sandwiches, n/(n - k - extra) each."""
    n, k = len(residuals), len(within)
    xs = transpose(within)
    robust = sandwich(bread, outer_sum(xs, [e * e for e in residuals], k))
    labels = sorted(set(entities))
    sums = [[sum(x[a] * e for x, e, g in zip(xs, residuals, entities) if g == label) for a in range(k)] for label in labels]
    clustered = sandwich(bread, outer_sum(sums, [1] * len(labels), k))
    scale = {"robust": Fraction(n, n - k - extra["robust"]), "clustered": Fraction(n, n - k - extra["clustered"])}
    found = {"robust": robust, "clustered": clustered}
    return {name: [float(m[j][j] * scale[name]) for j in range(k)] for name, m in found.items()}


def panel_case(rng, effects, blocks=1):
    """y = 2·x₂ + a whole level for each effect taken out (so y holds the small residuals), off by residuals: each
    entity's a multiple of [1, -2, 1] over its three periods, the multiples summing to 0 within each block of entities,
    beside a far smaller one along t. x₁ is t times an entity's own slope plus its own shift, off whole numbers by tenths,
    whose means round, and x₂ whole numbers; so before rounding to doubles every within regressor is orthogonal to the
    large residuals with either effect or both, and each cluster's scores cancel but for the small ones (the reference
    reads the stored doubles). With blocks, each block
    of entities has its own periods, so the panel falls apart into that many parts."""
    per_block = 2 * rng.randint(1, 2) if blocks > 1 else rng.randint(PANEL_ENTITIES[0], PANEL_ENTITIES[1])
    entity_count = per_block * blocks
    entities = [e for e in range(entity_count) for _ in range(PANEL_PERIODS)]
    times = [(e // per_block) * PANEL_PERIODS + t for e in range(entity_count) for t in range(PANEL_PERIODS)]
    steps = [t % PANEL_PERIODS for t in times]
    slopes = [1 + PANEL_TENTH * rng.randint(1, 9) for _ in range(entity_count)]
    shifts = [PANEL_TENTH * rng.randint(1, 9) for _ in range(entity_count)]
    columns = [[slopes[e] * t + shifts[e] for e, t in zip(entities, steps)], [(e + 1) * t for e, t in zip(entities, steps)]]
    entity_levels = [rng.randint(-5, 5) if effects != "time" else 0 for _ in range(entity_count)]
    time_levels = [rng.randint(-5, 5) if effects != "entity" else 0 for _ in range(max(times) + 1)]
    small = [rng.choice([-1, 1]) * 2.0 ** -rng.randint(30, 45) for _ in range(entity_count)]
    large = [v for _ in range(blocks) for v in paired_multiples(rng, per_block)]
    residuals = [large[e] * PANEL_CURVE[s] + small[e] * (s - 1) for e, s in zip(entities, steps)]
    ys = [2 * x2 + entity_levels[e] + time_levels[t] + r for x2, e, t, r in zip(columns[1], entities, times, residuals)]
    return {"effects": effects, "columns": columns, "ys": ys, "entities": entities, "times": times}


def paired_multiples(rng, count):
    """Whole numbers summing to 0: drawn ones and their negations, and a 0 for an odd count."""
    halves = [rng.randint(1, 9) for _ in range(count // 2)]
    return halves + [-v for v in halves] + [0] * (count % 2)


def panel_cases(rng):
    cases = []
    specs = [(PANEL_EFFECTS[index % len(PANEL_EFFECTS)], 1) for index in range(PANEL_CASES)]
    for effects, blocks in specs + [("both", PANEL_BLOCKS)] * PANEL_SPLIT_CASES:
        case = panel_case(rng, effects, blocks)
        dummies, effect_df = panel_dummies(case["entities"], case["times"], case["effects"])
        fitted = within_fit(case["columns"], case["ys"], dummies)
        n = len(case["ys"])
        extra = {"robust": effect_df, "clustered": 0 if case["effects"] == "entity" else effect_df}
        if fitted is None or n - len(case["columns"]) - effect_df <= 0:
            continue
        cases.append({**case, "diagonals": panel_diagonals(*fitted, case["entities"], extra)})
    return cases


def tenths_line(rng, steps, clusters):
    """Each cluster's own line in its step, slope and intercept off whole numbers by tenths."""
    slopes = [1 + PANEL_TENTH * rng.randint(1, 9) for _ in range(clusters)]
    shifts = [PANEL_TENTH * rng.randint(1, 9) for _ in range(clusters)]
    return [slopes[c] * t + shifts[c] for c, t in steps]


def iv_fit(exog, endog, instruments, ys):
    """The exact projections of X on Z, the structural residuals and (X̂ᵀX̂)⁻¹, for linearmodels' IV2SLS sandwiches at
    debiased=False; None where ZᵀZ or X̂ᵀX̂ is singular."""
    xs = transpose([[Fraction(v) for v in col] for col in exog + endog])
    zs = transpose([[Fraction(v) for v in col] for col in exog + instruments])
    k, m = len(xs[0]), len(zs[0])
    zz = inverse([[sum(z[a] * z[b] for z in zs) for b in range(m)] for a in range(m)])
    if zz is None:
        return None
    zx = [[sum(z[a] * x[b] for z, x in zip(zs, xs)) for b in range(k)] for a in range(m)]
    hats = [[sum(z[a] * zz[a][b] * zx[b][j] for a in range(m) for b in range(m)) for j in range(k)] for z in zs]
    bread = inverse([[sum(h[a] * h[b] for h in hats) for b in range(k)] for a in range(k)])
    if bread is None:
        return None
    moments = [sum(h[a] * Fraction(y) for h, y in zip(hats, ys)) for a in range(k)]
    beta = [sum(bread[a][b] * moments[b] for b in range(k)) for a in range(k)]
    residuals = [Fraction(y) - sum(b * v for b, v in zip(beta, x)) for x, y in zip(xs, ys)]
    return hats, residuals, bread


def iv_diagonals(hats, residuals, bread, groups):
    k = len(bread)
    robust = sandwich(bread, outer_sum(hats, [e * e for e in residuals], k))
    labels = sorted(set(groups))
    sums = [[sum(h[a] * e for h, e, g in zip(hats, residuals, groups) if g == label) for a in range(k)] for label in labels]
    clustered = sandwich(bread, outer_sum(sums, [1] * len(labels), k))
    return {name: [float(m[j][j]) for j in range(k)] for name, m in {"robust": robust, "clustered": clustered}.items()}


def iv_case(rng, with_exog, instrument_count):
    """y = 2·x + residuals: each cluster's a multiple of [1, -2, 1] over its three steps, beside a far smaller one along
    the step. Every instrument and the exogenous regressor are each cluster's own line in the step, off whole numbers by
    tenths, so before rounding to doubles the projections are lines in the step within each cluster too, orthogonal to the
    large residuals: each cluster's scores cancel but for the small ones (the reference reads the stored doubles). x is the first instrument off by tenths of its own."""
    clusters = rng.randint(IV_CLUSTERS[0], IV_CLUSTERS[1])
    steps = [(c, t) for c in range(clusters) for t in range(PANEL_PERIODS)]
    instruments = [tenths_line(rng, steps, clusters) for _ in range(instrument_count)]
    exog = [[1] * len(steps)] + ([tenths_line(rng, steps, clusters)] if with_exog else [])
    endog = [[z + PANEL_TENTH * rng.randint(-9, 9) for z in instruments[0]]]
    large = [rng.randint(1, 9) * rng.choice([-1, 1]) for _ in range(clusters)]
    small = [rng.choice([-1, 1]) * 2.0 ** -rng.randint(40, 50) for _ in range(clusters)]
    ys = [2 * x + large[c] * PANEL_CURVE[t] + small[c] * (t - 1) for x, (c, t) in zip(endog[0], steps)]
    return {"exog": exog[1:], "endog": endog, "instruments": instruments, "ys": ys, "groups": [c for c, _ in steps]}


def iv_cases(rng):
    cases = []
    for index in range(IV_CASES):
        case = iv_case(rng, *IV_VARIANTS[index % len(IV_VARIANTS)])
        fitted = iv_fit([[1] * len(case["ys"])] + case["exog"], case["endog"], case["instruments"], case["ys"])
        if fitted is not None:
            cases.append({**case, "diagonals": iv_diagonals(*fitted, case["groups"])})
    return cases


def main():
    rng = random.Random(SEED)
    cases = []
    specs = [issue_case()]
    while len(specs) < CASES:
        specs.append(drawn_case(rng))
    for columns, residuals, groups in specs:
        if len(set(groups)) < 2:
            continue
        found = covariances(columns, residuals, groups)
        if found is not None:
            cases.append({"columns": columns, "residuals": residuals, "groups": groups, "diagonals": found})
    weighted = weighted_cases(rng)
    OUT.write_text(json.dumps({"cases": cases, "weighted": weighted, "panel": panel_cases(rng), "iv": iv_cases(rng)}, indent=2) + "\n")


if __name__ == "__main__":
    main()
