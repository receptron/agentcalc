# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""LINPROG and MILP against scipy.optimize.linprog(method="highs") and scipy.optimize.milp: writes
tests/engine/fixtures/linprog-reference.json.

Run: uv run tests/tools/generate_linprog_reference.py

Each case is a formula with array arguments and scipy's status, objective, x and (LINPROG) duals. HiGHS may answer
any vertex among tied optima, so a generated case is kept only when its optimum is unique: for LINPROG exactly n
active constraints and bounds, each with a nonzero marginal (a nondegenerate, strictly complementary vertex, so x and
the duals are both unique); for MILP an enumeration of every whole assignment in the box, whose best value must match
milp at mip_rel_gap=0, whose runner-up must be strictly worse, and whose continuous part must be a unique LP optimum.
Infeasible and unbounded programs, and hand-written transport, blending and assignment problems, are added.
"""

import itertools
import json
from pathlib import Path

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, linprog, milp

SEED = 20261213
LINPROG_CASES = 60
MILP_CASES = 40
ACTIVE = 1e-9
MARGINAL = 1e-6
RUNNER_UP_GAP = 1e-6
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "linprog-reference.json"

rng = np.random.default_rng(SEED)


def number(value):
    """A coefficient as the formula writes it: integers, and some with one decimal."""
    return float(value) if float(value) != int(value) else int(value)


def array(rows):
    return "{" + ";".join(",".join(cell(v) for v in row) for row in rows) + "}"


def cell(value):
    if value is None:
        return '"inf"'
    if value == -np.inf:
        return '"-inf"'
    if value == np.inf:
        return '"inf"'
    return repr(number(value))


def bound_cells(bounds):
    return [[cell(-np.inf if lo is None else lo), cell(np.inf if hi is None else hi)] for lo, hi in bounds]


def formula(name, c, a_ub, b_ub, a_eq, b_eq, bounds, last):
    parts = [array([c]), array(a_ub) if a_ub else "", array([[v] for v in b_ub]) if b_ub else ""]
    parts += [array(a_eq) if a_eq else "", array([[v] for v in b_eq]) if b_eq else ""]
    parts.append("" if bounds is None else "{" + ";".join(",".join(pair) for pair in bound_cells(bounds)) + "}")
    parts.append(last)
    while parts and parts[-1] == "":
        parts.pop()
    return f"={name}(" + ", ".join(parts) + ")"


def clean(values):
    return [0.0 if abs(v) == 0 else float(v) for v in values]


def scipy_bounds(bounds, n):
    return [(0, None)] * n if bounds is None else bounds


def active_count(res, a_ub, b_ub, bounds, n):
    """Active rows and bounds, or None when any active one has a zero marginal (a tie could exist)."""
    count = 0
    if a_ub:
        slack = np.asarray(b_ub) - np.asarray(a_ub) @ res.x
        for s, m in zip(slack, res.ineqlin.marginals):
            if abs(s) <= ACTIVE:
                if abs(m) <= MARGINAL:
                    return None
                count += 1
    if res.eqlin.marginals.size:
        if np.any(np.abs(res.eqlin.marginals) <= MARGINAL):
            return None
        count += res.eqlin.marginals.size
    for i, (lo, hi) in enumerate(scipy_bounds(bounds, n)):
        at_lower = lo is not None and abs(res.x[i] - lo) <= ACTIVE
        at_upper = hi is not None and abs(res.x[i] - hi) <= ACTIVE
        if at_lower or at_upper:
            m = res.lower.marginals[i] if at_lower else res.upper.marginals[i]
            if abs(m) <= MARGINAL:
                return None
            count += 1
    return count


def random_bounds(n):
    kinds = rng.integers(0, 5, size=n)
    if all(k == 0 for k in kinds) and rng.random() < 0.5:
        return None
    pairs = []
    for k in kinds:
        lo = int(rng.integers(-4, 2))
        hi = lo + int(rng.integers(1, 8))
        pairs.append([(0, None), (None, None), (lo, hi), (None, hi), (lo, None)][k])
    return pairs


def coefficient():
    value = int(rng.integers(-5, 9))
    return value + 0.5 if rng.random() < 0.2 else value


def random_program(n, m_ub, m_eq):
    c = [coefficient() for _ in range(n)]
    a_ub = [[coefficient() for _ in range(n)] for _ in range(m_ub)]
    b_ub = [int(rng.integers(1, 25)) for _ in range(m_ub)]
    a_eq = [[coefficient() for _ in range(n)] for _ in range(m_eq)]
    b_eq = [int(rng.integers(-3, 10)) for _ in range(m_eq)]
    return c, a_ub, b_ub, a_eq, b_eq, random_bounds(n)


def solve_lp(c, a_ub, b_ub, a_eq, b_eq, bounds):
    n = len(c)
    return linprog(
        c,
        A_ub=a_ub or None,
        b_ub=b_ub or None,
        A_eq=a_eq or None,
        b_eq=b_eq or None,
        bounds=scipy_bounds(bounds, n),
        method="highs",
    )


def linprog_case(program, label, duals=True):
    c, a_ub, b_ub, a_eq, b_eq, bounds = program
    res = solve_lp(*program)
    case = {"kind": "linprog", "label": label, "status": int(res.status)}
    case["formula"] = formula("LINPROG", c, a_ub, b_ub, a_eq, b_eq, bounds, "TRUE" if duals else "")
    if res.status == 0:
        case.update(x=clean(res.x), fun=float(res.fun), ineqlin=clean(res.ineqlin.marginals), eqlin=clean(res.eqlin.marginals))
        case["unique"] = active_count(res, a_ub, b_ub, bounds, len(c)) == len(c)
    return case, res


def generated_linprog():
    cases = []
    while len(cases) < LINPROG_CASES:
        n = int(rng.integers(1, 6))
        program = random_program(n, int(rng.integers(0, 6)), int(rng.integers(0, min(n, 3))))
        case, res = linprog_case(program, f"generated {len(cases)}")
        if res.status != 0 or active_count(res, program[1], program[2], program[5], n) != n:
            continue
        cases.append(case)
    return cases


def constraints_of(a_ub, b_ub, a_eq, b_eq):
    found = []
    if a_ub:
        found.append(LinearConstraint(a_ub, -np.inf, b_ub))
    if a_eq:
        found.append(LinearConstraint(a_eq, b_eq, b_eq))
    return found


def milp_solve(c, a_ub, b_ub, a_eq, b_eq, bounds, integrality):
    lower = [-np.inf if lo is None else lo for lo, _ in scipy_bounds(bounds, len(c))]
    upper = [np.inf if hi is None else hi for _, hi in scipy_bounds(bounds, len(c))]
    return milp(
        c,
        constraints=constraints_of(a_ub, b_ub, a_eq, b_eq),
        integrality=integrality,
        bounds=Bounds(lower, upper),
        options={"mip_rel_gap": 0},
    )


def enumerated(program, integrality):
    """Each whole assignment's LP optimum over the rest: [(fun, res, assignment)] sorted, or None when a box is open."""
    c, a_ub, b_ub, a_eq, b_eq, bounds = program
    pairs = scipy_bounds(bounds, len(c))
    whole = [i for i, flag in enumerate(integrality) if flag == 1]
    if any(pairs[i][0] is None or pairs[i][1] is None for i in whole):
        return None
    ranges = [range(int(np.ceil(pairs[i][0])), int(np.floor(pairs[i][1])) + 1) for i in whole]
    found = []
    for assignment in itertools.product(*ranges):
        fixed = list(pairs)
        for i, value in zip(whole, assignment):
            fixed[i] = (value, value)
        res = solve_lp(c, a_ub, b_ub, a_eq, b_eq, fixed)
        if res.status == 3:
            return None
        if res.status == 0:
            found.append((float(res.fun), res, assignment, fixed))
    return sorted(found, key=lambda item: item[0])


def unique_continuous(program, best, integrality):
    """Whether the continuous part at the best assignment has a unique optimum."""
    c, a_ub, b_ub, _, _, _ = program
    free = sum(1 for flag in integrality if flag == 0)
    if free == 0:
        return True
    _, res, _, fixed = best
    count = active_count(res, a_ub, b_ub, fixed, len(c))
    return count is not None and count == len(c)


def milp_case(program, integrality, label):
    c, a_ub, b_ub, a_eq, b_eq, bounds = program
    res = milp_solve(*program, integrality)
    case = {"kind": "milp", "label": label, "status": int(res.status)}
    case["formula"] = formula("MILP", c, a_ub, b_ub, a_eq, b_eq, bounds, array([integrality]))
    if res.status == 0:
        case.update(x=clean(res.x), fun=float(res.fun))
        found = enumerated(program, integrality)
        case["unique"] = bool(found) and (len(found) == 1 or found[1][0] - found[0][0] > RUNNER_UP_GAP)
        case["unique"] = case["unique"] and unique_continuous(program, found[0], integrality)
    return case, res


def generated_milp():
    cases = []
    while len(cases) < MILP_CASES:
        n = int(rng.integers(1, 5))
        program = random_program(n, int(rng.integers(1, 5)), int(rng.integers(0, 2)))
        c, a_ub, b_ub, a_eq, b_eq, _ = program
        bounds = [(int(lo), int(lo) + int(rng.integers(1, 6))) for lo in rng.integers(-3, 2, size=n)]
        program = (c, a_ub, b_ub, a_eq, b_eq, bounds)
        integrality = [int(v) for v in rng.integers(0, 2, size=n)]
        if sum(integrality) == 0:
            integrality[0] = 1
        case, res = milp_case(program, integrality, f"generated {len(cases)}")
        found = enumerated(program, integrality)
        if res.status != 0 or not found:
            continue
        if abs(found[0][0] - res.fun) > 1e-9 * max(1, abs(res.fun)):
            raise SystemExit(f"milp disagrees with enumeration: {case['formula']}")
        if len(found) > 1 and found[1][0] - found[0][0] <= RUNNER_UP_GAP:
            continue
        if not unique_continuous(program, found[0], integrality):
            continue
        cases.append(case)
    return cases


def written_cases():
    cases = []
    # Transport: two plants (supply 25, 30) to three markets (demand 10, 25, 15), unit costs per route.
    cost = [8, 6, 10, 9, 12, 13]
    a_ub = [[1, 1, 1, 0, 0, 0], [0, 0, 0, 1, 1, 1]]
    a_eq = [[1, 0, 0, 1, 0, 0], [0, 1, 0, 0, 1, 0], [0, 0, 1, 0, 0, 1]]
    transport = (cost, a_ub, [25, 30], a_eq, [10, 25, 15], None)
    cases.append(linprog_case(transport, "transport")[0])
    # Blending: two feeds into one tonne, protein at least 0.3 and fat at most 0.08, cheapest mix.
    blending = ([0.3, 0.9], [[-0.09, -0.6], [0.02, 0.06]], [-0.3, 0.08], [[1, 1]], [1], None)
    cases.append(linprog_case(blending, "blending")[0])
    # Assignment: three workers to three jobs, each once, distinct costs.
    costs = [9, 2, 7, 6, 4, 3, 5, 8, 1]
    rows = [[1 if i // 3 == r else 0 for i in range(9)] for r in range(3)]
    cols = [[1 if i % 3 == k else 0 for i in range(9)] for k in range(3)]
    assignment = (costs, [], [], rows + cols, [1] * 6, [(0, 1)] * 9)
    cases.append(milp_case(assignment, [1] * 9, "assignment")[0])
    # The textbook: maximise x + 2y under x + y ≤ 4, x + 3y ≤ 6.
    cases.append(linprog_case(([-1, -2], [[1, 1], [1, 3]], [4, 6], [], [], None), "textbook")[0])
    # Free variables and an equality: x free, y in [0, 3]; min 2x + y with x − y = 1 and x + y ≥ 2.
    cases.append(linprog_case(([2, 1], [[-1, -1]], [-2], [[1, -1]], [1], [(None, None), (0, 3)]), "free variable")[0])
    # Infeasible, unbounded, and bounds that cross.
    cases.append(linprog_case(([1, 1], [[1, 1]], [-1], [], [], None), "infeasible")[0])
    cases.append(linprog_case(([-1, 1], [[-1, 1]], [2], [], [], None), "unbounded")[0])
    cases.append(linprog_case(([1], [], [], [], [], [(2, 1)]), "crossed bounds")[0])
    # A whole-number program that is infeasible though its relaxation is not: 2x = 1.
    cases.append(milp_case(([1], [], [], [[2]], [1], [(0, 5)]), [1], "integer infeasible")[0])
    # A relaxation within HiGHS's 1e-6 integrality tolerance of a whole number: milp accepts x = 1 though 1 > 0.9999995.
    near, _ = milp_case(([-1], [[1]], [0.9999995], [], [], [(0, None)]), [1], "near-integer relaxation")
    near["unique"] = True
    cases.append(near)
    # Knapsack: values 10, 13, 7, 8 and weights 3, 4, 2, 3, capacity 7, each item once.
    knapsack = ([-10, -13, -7, -8], [[3, 4, 2, 3]], [7], [], [], [(0, 1)] * 4)
    cases.append(milp_case(knapsack, [1, 1, 1, 1], "knapsack")[0])
    return cases


def main():
    cases = written_cases() + generated_linprog() + generated_milp()
    payload = {
        "source": "scipy 1.18.1 optimize.linprog(method='highs') and optimize.milp (mip_rel_gap=0), numpy 2.5.2",
        "seed": SEED,
        "cases": cases,
    }
    OUT.write_text(json.dumps(payload, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
