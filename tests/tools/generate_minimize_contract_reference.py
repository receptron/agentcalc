# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The contract MINIMIZE's SLSQP is held to, on scaled and ill-conditioned problems, against scipy 1.18.1.

Writes tests/engine/fixtures/minimize-contract-reference.json, which tests/engine/test_minimizeConstraints.ts reads.
Each case is a strictly convex quadratic s*SUM(w*(p-c)^2) + SUM(l*p) under linear rows (and sometimes a box), with s,
w (down to nearly flat), the row scales and a linear term along a row's normal drawn across decades, and some
started at their own minimum; a case is drawn again unless double precision determines its minimum to the location
tolerance, through f and through scipy's difference step (no evaluation of f could do better, and where f's rounding
swamps its slope the noise decides where any SLSQP stops; see resolvable). Its exact minimum comes from the KKT
system of the one active set that is primal and dual feasible. scipy's SLSQP (default options) is run from the same
start: "scipy_kkt" records whether it reached that minimum, with f as given and with f scaled by 1 ± 1E-12 (a tie at
one of Kraft's thresholds that rounding decides is no contract), and "scipy_x" / "scipy_fun" / "scipy_success" where it
stopped. The contract: where scipy_kkt, the engine must answer the minimum; elsewhere it may answer the minimum, the
point scipy stops at or one whose f is within Kraft's absolute accuracy of that point's (where scipy reports
success), a point whose f is within that accuracy of the minimum's (his tests cannot tell them apart, so scipy's
stopping may land on any of them), or #NUM!.
Regenerate with:  uv run tests/tools/generate_minimize_contract_reference.py [--seed N]
"""

import argparse
import itertools
import json
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "minimize-contract-reference.json"
DEFAULT_SEED = 1727
CASES = 60
MAX_SIZE = 3
MAX_INEQUALITIES = 3
# Where scipy's x must sit beside the exact minimum, relative to max(1, |x|), to count as reaching it: the engine's
# location tolerance.
LOCATION_TOLERANCE = 1e-4
# Decades drawn for the objective's scale, the curvature spread and the row scales; rows stay below the stated
# limit, where one unit in x's last place moves a row past the feasibility tolerance.
OBJECTIVE_DECADES = (-6, 6)
CURVATURE_DECADES = (-6, 4)
ROW_DECADES = (-2, 5)
NORMAL_TERM_DECADES = (0, 6)
SPREAD = 2.0
BOX_CHANCE = 0.3
EQUALITY_CHANCE = 0.4
NORMAL_TERM_CHANCE = 0.3
# A search started at its own minimum must stop there; the stall tests are what decide it.
START_AT_MINIMUM_CHANCE = 0.3
# scipy's reaching the minimum counts only where it also does so with f scaled by these: a run that rounding at one
# of Kraft's threshold ties decides is no contract on which side MINIMIZE's own rounding lands.
ROBUSTNESS_SCALES = (1 + 1e-12, 1 - 1e-12)
# Primal and dual feasibility of a candidate active set, relative to each row's scale.
KKT_SLACK = 1e-9
REFINEMENTS = 3
# Units of f's rounding that its terms can stack while it is evaluated.
RESOLVE_MARGIN = 4


def decade(rng, bounds):
    return 10.0 ** rng.uniform(*bounds)


def literal(value):
    return repr(float(value)).replace("e", "E")


def row_literal(values):
    return "{" + ",".join(literal(v) for v in values) + "}"


def matrix_literal(rows):
    return "{" + ";".join(",".join(literal(v) for v in row) for row in rows) + "}"


def column_literal(values):
    return "{" + ";".join(literal(v) for v in values) + "}"


def scaled_rows(rng, count, size):
    return [rng.normal(size=size) * decade(rng, ROW_DECADES) for _ in range(count)]


def problem(rng):
    size = int(rng.integers(1, MAX_SIZE + 1))
    point = rng.uniform(-SPREAD, SPREAD, size)
    scale = decade(rng, OBJECTIVE_DECADES)
    weights = np.array([decade(rng, CURVATURE_DECADES) for _ in range(size)])
    centre = rng.uniform(-3, 3, size)
    linear = scale * rng.uniform(-5, 5, size)
    inequalities = scaled_rows(rng, int(rng.integers(0, MAX_INEQUALITIES + 1)), size)
    rhs = [row @ point + abs(row).max() * rng.uniform(0, 1) for row in inequalities]
    equalities = scaled_rows(rng, 1 if size > 1 and rng.uniform() < EQUALITY_CHANCE else 0, size)
    rhs_eq = [row @ point for row in equalities]
    normals = equalities + inequalities
    if normals and rng.uniform() < NORMAL_TERM_CHANCE:
        normal = normals[0]
        linear = linear + scale * decade(rng, NORMAL_TERM_DECADES) * normal / abs(normal).max()
    box = None
    if rng.uniform() < BOX_CHANCE:
        box = [(p - SPREAD * rng.uniform(), p + SPREAD * rng.uniform()) for p in point]
    start = rng.uniform(-3, 3, size)
    return {
        "scale": scale, "weights": weights, "centre": centre, "linear": linear,
        "inequalities": inequalities, "rhs": rhs, "equalities": equalities, "rhs_eq": rhs_eq,
        "box": box, "start": start,
    }


def objective(case):
    return lambda p: case["scale"] * float(np.sum(case["weights"] * (p - case["centre"]) ** 2)) + float(case["linear"] @ p)


def formula(case):
    size = len(case["start"])
    lam = (
        f"LAMBDA(p,{literal(case['scale'])}*SUMPRODUCT({row_literal(case['weights'])},(p-{row_literal(case['centre'])})^2)"
        f"+SUMPRODUCT({row_literal(case['linear'])},p))"
    )
    box = case["box"]
    lower = row_literal([b[0] for b in box]) if box else ""
    upper = row_literal([b[1] for b in box]) if box else ""
    ub = (matrix_literal(case["inequalities"]), column_literal(case["rhs"])) if case["inequalities"] else ("", "")
    eq = (matrix_literal(case["equalities"]), column_literal(case["rhs_eq"])) if case["equalities"] else ("", "")
    args = [lam, row_literal(case["start"]), lower, upper, "", *ub, *eq]
    while args[-1] == "":
        args.pop()
    assert size >= 1
    return "=MINIMIZE(" + ",".join(args) + ")"


def all_rows(case):
    """Every inequality as (a, b) for a.x <= b, the box's sides included."""
    rows = list(zip(case["inequalities"], case["rhs"]))
    for k, (low, high) in enumerate(case["box"] or []):
        unit = np.zeros(len(case["start"]))
        unit[k] = 1.0
        rows += [(-unit, -low), (unit, high)]
    return rows


def kkt_point(case, active, rows):
    size = len(case["start"])
    hessian = np.diag(2 * case["scale"] * case["weights"])
    gradient = case["linear"] - 2 * case["scale"] * case["weights"] * case["centre"]
    normals = [row for row in case["equalities"]] + [rows[i][0] for i in active]
    levels = list(case["rhs_eq"]) + [rows[i][1] for i in active]
    count = len(normals)
    system = np.zeros((size + count, size + count))
    system[:size, :size] = hessian
    for j, normal in enumerate(normals):
        system[:size, size + j] = normal
        system[size + j, :size] = normal
    right = np.concatenate([-gradient, np.array(levels, float)])
    if count and np.linalg.matrix_rank(np.array(normals)) < count:
        return None
    solution = np.linalg.solve(system, right)
    # A large linear term makes the right side large beside the rows' levels; refinement recovers the digits.
    for _ in range(REFINEMENTS):
        solution = solution + np.linalg.solve(system, right - system @ solution)
    x, multipliers = solution[:size], solution[size + len(case["equalities"]):]
    scales = [abs(a).max() * max(1.0, abs(x).max(), abs(b)) for a, b in rows]
    if any(a @ x - b > KKT_SLACK * s for (a, b), s in zip(rows, scales)):
        return None
    if any(m < -KKT_SLACK * max(np.finfo(float).tiny, abs(multipliers).max()) for m in multipliers):
        return None
    return x


def exact_minimum(case):
    rows = all_rows(case)
    size = len(case["start"])
    candidates = (
        kkt_point(case, active, rows)
        for count in range(0, min(len(rows), size - len(case["equalities"])) + 1)
        for active in itertools.combinations(range(len(rows)), count)
    )
    found = next((x for x in candidates if x is not None), None)
    assert found is not None, case
    return found


def resolvable(case, exact):
    """Whether double precision determines the minimum to the location tolerance: along each coordinate, the shift
    whose change in f stays within f's rounding (its terms' size times a few units) is inside the tolerance, and so
    is the shift that rounding's slope over scipy's difference step makes, unless the rows and the box pin every
    coordinate (a vertex)."""
    rows = all_rows(case)
    pinned = sum(abs(a @ exact - b) <= KKT_SLACK * abs(a).max() * max(1.0, abs(exact).max(), abs(b)) for a, b in rows)
    if pinned + len(case["equalities"]) >= len(exact):
        return True
    terms = case["scale"] * np.sum(case["weights"] * (exact - case["centre"]) ** 2) + np.sum(np.abs(case["linear"] * exact))
    shifts = np.sqrt(RESOLVE_MARGIN * np.finfo(float).eps * max(1.0, terms) / (case["scale"] * case["weights"]))
    # scipy's forward difference sees f's rounding over its step √ε as a slope of about √ε times f's terms; where the
    # curvature turns that slope into a shift past the tolerance, the noise decides where any SLSQP stops.
    slope_noise = RESOLVE_MARGIN * np.sqrt(np.finfo(float).eps) * max(1.0, terms)
    noise_shifts = slope_noise / (2 * case["scale"] * case["weights"])
    room = LOCATION_TOLERANCE * np.maximum(1.0, np.abs(exact))
    return bool(np.all(shifts <= room) and np.all(noise_shifts <= room))


def scipy_run(case, exact, scale=1.0):
    constraints = [{"type": "ineq", "fun": lambda p, a=a, b=b: b - a @ p} for a, b in zip(case["inequalities"], case["rhs"])]
    constraints += [{"type": "eq", "fun": lambda p, a=a, b=b: a @ p - b} for a, b in zip(case["equalities"], case["rhs_eq"])]
    f = objective(case)
    run = minimize(lambda p: scale * f(p), case["start"], method="SLSQP", bounds=case["box"], constraints=constraints)
    near = bool(np.all(np.abs(run.x - exact) <= LOCATION_TOLERANCE * np.maximum(1.0, np.abs(exact))))
    return bool(run.success) and near, run


def scipy_reaches(case, exact):
    """Whether scipy reaches the minimum, with f as given and scaled by each of ROBUSTNESS_SCALES, and its run on f."""
    reached, run = scipy_run(case, exact)
    robust = reached and all(scipy_run(case, exact, scale)[0] for scale in ROBUSTNESS_SCALES)
    return robust, run


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    seed = parser.parse_args().seed
    print(f"seed {seed}")
    rng = np.random.default_rng(seed)
    cases = []
    while len(cases) < CASES:
        case = problem(rng)
        exact = exact_minimum(case)
        if not resolvable(case, exact):
            continue
        if rng.uniform() < START_AT_MINIMUM_CHANCE:
            case["start"] = exact.copy()
        reached, run = scipy_reaches(case, exact)
        cases.append({
            "formula": formula(case),
            "x": exact.tolist(),
            "fun": objective(case)(exact),
            "scipy_kkt": reached,
            "scipy_status": int(run.status),
            "scipy_success": bool(run.success),
            "scipy_x": run.x.tolist(),
            "scipy_fun": float(run.fun),
        })
    OUT.write_text(json.dumps({"scipy": "1.18.1", "seed": seed, "cases": cases}, indent=2) + "\n")
    print(f"{sum(c['scipy_kkt'] for c in cases)} of {len(cases)} reached by scipy")


if __name__ == "__main__":
    main()
