// MINIMIZE and MAXIMIZE with linear constraints (method "slsqp"; LAMBDA constraints in test_minimizeNonlinearConstraints.ts), checked against scipy 1.18.1's SLSQP
// (fixtures/minimize-constraints-reference.json, from tests/tools/generate_minimize_constraints_reference.py):
// f(x) agrees with scipy's tight run up to rounding, either way (lower would mean x misses the constraints),
// with x beside scipy's. The contract on scaled, ill-conditioned programs (fixtures/minimize-contract-reference.json,
// from tests/tools/generate_minimize_contract_reference.py [--seed N]): where scipy reaches the minimum the engine
// does, and elsewhere it answers what scipy's stopping would, or #NUM!. Then the argument rules both ways, the rules of the search, and generated properties
// against QUADPROG and an exact projection, which print their seed; rerun one with MINIMIZE_SLSQP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { DIFFERENCE_TOLERANCE, LOCATION_TOLERANCE, NO_ROWS, scale, spilled } from "./minimizeConstraintsShared.ts";
import { field, isNumbers } from "./fixtureGuards.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { chosenMethod } from "../../src/engine/functions/minimize-math.ts";
import { identityFactor, ldlFactored, type LdlFactor } from "../../src/engine/functions/ldl-factor-math.ts";
import type { LinearRows, VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { solveQuadraticProgram } from "../../src/engine/functions/quadratic-program-math.ts";
import { constrainedMinimum, type ConstraintSet } from "../../src/engine/functions/slsqp-math.ts";
import { subproblemStep, type SubproblemInput } from "../../src/engine/functions/slsqp-subproblem-math.ts";
import { restorationStep } from "../../src/engine/functions/slsqp-restoration-math.ts";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// How much further than scipy's default run the engine's objective may sit from the tight run, relative to max(1, |f|): rounding only.
const OBJECTIVE_SLACK = 1e-9;
// The generated programs: the engine's f beside QUADPROG's, and the constraints met, to this share of max(1, |f|).
const PROGRAM_TOLERANCE = 1e-7;
const EVALUATIONS = 100000;
// The subproblem is solved through B's Cholesky factor, whose square roots round: a few units of the last place.
const ROUNDING_UNITS = 4;
// A B of condition 1E12 places the shallow direction's step only to about 1E-4 of it.
const VALLEY_TOLERANCE = 1e-3;

const assertWithinRounding = (actual: readonly number[], expected: readonly number[]): void =>
  expected.forEach((value, at) =>
    assert.ok(Math.abs((actual[at] ?? Number.NaN) - value) <= ROUNDING_UNITS * Number.EPSILON * Math.max(1, Math.abs(value)), String(actual)),
  );

interface FeasibleCase {
  formula: string;
  infeasible: false;
  x_best: number[];
  fun_best: number;
  x_default: number[];
  fun_default: number;
}

interface InfeasibleCase {
  formula: string;
  infeasible: true;
}

const isReferenceCase = (value: unknown): value is FeasibleCase | InfeasibleCase => {
  if (!isObject(value) || typeof field(value, "formula") !== "string") return false;
  if (field(value, "infeasible") === true) return true;
  return (
    field(value, "infeasible") === false &&
    isNumbers(field(value, "x_best")) &&
    typeof field(value, "fun_best") === "number" &&
    isNumbers(field(value, "x_default")) &&
    typeof field(value, "fun_default") === "number"
  );
};

/** Whether `found` sits at scipy's default answer or nearer the tight one: no further from `best` than `scipyDefault`
 *  is, plus `slack`. */
const asNearAsScipy = (found: number, best: number, scipyDefault: number, slack: number): boolean =>
  Math.abs(found - best) <= Math.abs(scipyDefault - best) + slack * scale(best);

const cases = referenceCases("minimize-constraints-reference.json", isReferenceCase);
const dot = (a: number[], b: number[]): number => a.reduce((total, value, at) => total + value * (b[at] ?? 0), 0);

describe("MINIMIZE with constraints agrees with scipy's SLSQP", () => {
  cases.forEach((reference) => {
    it(reference.formula, () => {
      const answer = spilled(reference.formula);
      if (reference.infeasible) {
        assert.deepEqual(answer, ["#N/A"]);
        return;
      }
      assert.ok(isNumbers(answer), String(answer));
      const size = reference.x_best.length;
      const [x, value] = [answer.slice(0, size), answer[size] ?? Number.NaN];
      const context = `x ${String(x)}, f ${value} against scipy's default ${String(reference.x_default)}, ${reference.fun_default}`;
      assert.ok(asNearAsScipy(value, reference.fun_best, reference.fun_default, OBJECTIVE_SLACK), context);
      x.forEach((entry, at) => {
        assert.ok(asNearAsScipy(entry, reference.x_best[at] ?? Number.NaN, reference.x_default[at] ?? Number.NaN, LOCATION_TOLERANCE), context);
      });
    });
  });
});

interface ContractCase {
  formula: string;
  x: number[];
  fun: number;
  scipy_kkt: boolean;
  scipy_success: boolean;
  scipy_x: number[];
  scipy_fun: number;
}

const isContractCase = (value: unknown): value is ContractCase =>
  isObject(value) &&
  typeof field(value, "formula") === "string" &&
  isNumbers(field(value, "x")) &&
  typeof field(value, "fun") === "number" &&
  typeof field(value, "scipy_kkt") === "boolean" &&
  typeof field(value, "scipy_success") === "boolean" &&
  isNumbers(field(value, "scipy_x")) &&
  typeof field(value, "scipy_fun") === "number";

const contractCases = referenceCases("minimize-contract-reference.json", isContractCase);
const isNear = (answer: readonly unknown[], expected: readonly number[]): boolean =>
  expected.every((value, at) => {
    const entry = answer[at];
    return typeof entry === "number" && Math.abs(entry - value) <= LOCATION_TOLERANCE * scale(value);
  });
// Kraft's stopping tests are absolute, with scipy's default acc: a point whose f is this close to the minimum's is one
// they cannot tell from it.
const KRAFT_ACCURACY = 1e-6;

/** Where scipy does not reach the minimum, what its stopping could answer: the point it stops at, or one whose f is
 *  within Kraft's accuracy of that point's or of the minimum's. */
const isWhereScipyStops = (answer: readonly unknown[], reference: ContractCase): boolean => {
  const value = answer[reference.x.length];
  const within = (target: number): boolean => typeof value === "number" && Math.abs(value - target) < KRAFT_ACCURACY;
  return (reference.scipy_success && (isNear(answer, reference.scipy_x) || within(reference.scipy_fun))) || within(reference.fun);
};

describe("the contract on scaled, ill-conditioned programs: scipy's minimum is ours, and elsewhere scipy's stop or #NUM!", () => {
  contractCases.forEach((reference) => {
    it(reference.formula, () => {
      const answer = spilled(reference.formula);
      if (isNear(answer, reference.x)) return;
      assert.ok(!reference.scipy_kkt, `scipy reached ${String(reference.x)}; the engine answered ${String(answer)}`);
      if (isWhereScipyStops(answer, reference)) return;
      assert.deepEqual(answer, ["#NUM!"], `neither the minimum ${String(reference.x)} nor scipy's stop ${String(reference.scipy_x)}`);
    });
  });
});

describe("the constraint arguments", () => {
  const equality = "{1,1}, 1";
  const objective = "LAMBDA(p, SUMSQ(p))";

  it('runs "slsqp" by default with constraints, and only "slsqp" takes them', () => {
    const byDefault = spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , ${equality})`);
    assert.deepEqual(byDefault, spilled(`=MINIMIZE(${objective}, {3,-1}, , , "slsqp", , , ${equality})`));
    ["nelder-mead", "bfgs", "l-bfgs-b"].forEach((method) => {
      assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , "${method}", , , ${equality})`), ["#VALUE!"], method);
    });
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , "simplex", , , ${equality})`), ["#VALUE!"]);
  });

  it("leaves a call without constraints as it was, and spills down a column for a column start", () => {
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , , )`), spilled(`=MINIMIZE(${objective}, {3,-1})`));
    const column = spilledBeside(`=MINIMIZE(${objective}, {3;-1}, , , , , , {1,1}, 1)`, [[""]]);
    assert.equal(column.length, 4);
    assert.ok(column.every((row) => row.length === 1));
  });

  it("reads linear rows as LINPROG does: one side alone or a size that disagrees with x is #VALUE!", () => {
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , {1,1})`), ["#VALUE!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , {1,1})`), ["#VALUE!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , {1,1,1}, 1)`), ["#VALUE!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , {1,1}, {1;2})`), ["#VALUE!"]);
    // A blank coefficient is 0, as in LINPROG: x₂ ≥ 1 alone holds.
    const blank = spilledBeside(`=MINIMIZE(${objective}, {3,-1}, , , , A1:B1, -1)`, [["", -1]]).flat();
    assert.deepEqual(blank, spilled(`=MINIMIZE(${objective}, {3,-1}, , , , {0,-1}, -1)`));
  });

  it("reads the argument after b_eq as g_ub, and answers the objective's error at the start", () => {
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , ${equality}, LAMBDA(p, "one"))`), ["#VALUE!"]);
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p, NA()), {3,-1}, , , , , , ${equality})`), ["#N/A"]);
  });

  it("keeps x in its box with the constraints, and MAXIMIZE answers f, not −f", () => {
    const boxed = spilled(`=MINIMIZE(LAMBDA(p, -INDEX(p,1)-INDEX(p,2)), {0,0}, 0, {0.25,5}, , {1,1}, 1)`);
    assert.ok(isNumbers(boxed), String(boxed));
    assert.ok(Math.abs((boxed[0] ?? Number.NaN) - 0.25) < LOCATION_TOLERANCE && Math.abs((boxed[1] ?? Number.NaN) - 0.75) < LOCATION_TOLERANCE, String(boxed));
    const most = spilled(`=MAXIMIZE(LAMBDA(p, INDEX(p,1)+INDEX(p,2)), {0,0}, 0, {0.25,5}, , {1,1}, 1)`);
    assert.ok(isNumbers(most) && Math.abs((most[2] ?? Number.NaN) - 1) < LOCATION_TOLERANCE, String(most));
  });
});

describe("the rules beside the search", () => {
  it("chooses SLSQP for constraints and refuses another method with them", () => {
    assert.equal(chosenMethod(undefined, undefined, true), "slsqp");
    assert.equal(chosenMethod("slsqp", undefined, false), "slsqp");
    assert.equal(chosenMethod(undefined, undefined, false), "nelder-mead");
    assert.equal(chosenMethod(undefined, { lower: [0], upper: [1] }, false), "l-bfgs-b");
    assert.equal(chosenMethod("nelder-mead", undefined, true), VALUE_ERROR);
    assert.equal(chosenMethod("l-bfgs-b", { lower: [0], upper: [1] }, true), VALUE_ERROR);
  });
});

function factorOf(matrix: Matrix): LdlFactor {
  const factor = ldlFactored(matrix);
  assert.ok(!isSpreadsheetErrorValue(factor));
  return factor;
}

const plain = (overrides: Partial<SubproblemInput>): SubproblemInput => ({
  curvature: identityFactor(2),
  gradient: [-1, -1],
  box: [
    { lower: -Infinity, upper: Infinity },
    { lower: -Infinity, upper: Infinity },
  ],
  inequalityValues: [],
  inequalityGradients: [],
  equalityValues: [],
  equalityGradients: [],
  ...overrides,
});

describe("the step's subproblem", () => {
  it("solves a B whose diagonal spans many decades, which QUADPROG alone reads as flat", () => {
    const steep = factorOf([
      [2e11, 0],
      [0, 2],
    ]);
    const step = subproblemStep(plain({ curvature: steep, gradient: [2e11, 2], inequalityValues: [-1], inequalityGradients: [[1, 0]] }));
    assert.ok(!isSpreadsheetErrorValue(step));
    assertWithinRounding(step.d, [-1, -1]);
    assert.deepEqual(step.inequalityMultipliers, [0]);
    const boxed = subproblemStep(
      plain({
        curvature: steep,
        gradient: [2e11, 2],
        box: [
          { lower: -0.5, upper: 1 },
          { lower: -Infinity, upper: Infinity },
        ],
      }),
    );
    assert.ok(!isSpreadsheetErrorValue(boxed));
    assertWithinRounding(boxed.d, [-0.5, -1]);
  });

  it("solves a B steep along one direction and shallow across it, as BFGS learns on a steep valley", () => {
    const valley = factorOf([
      [2e12 + 2, 2e12],
      [2e12, 2e12],
    ]);
    const step = subproblemStep(plain({ curvature: valley, gradient: [-5960000002, -5960000000], inequalityValues: [-5], inequalityGradients: [[1, 0]] }));
    assert.ok(!isSpreadsheetErrorValue(step));
    const newton = [1, -1 + 5960000000 / 2e12];
    step.d.forEach((entry, at) => assert.ok(Math.abs(entry - (newton[at] ?? 0)) <= VALLEY_TOLERANCE, String(step.d)));
  });

  it("steps to the subproblem's minimum with the multiplier of an active row, and 0 for an inactive one", () => {
    const step = subproblemStep(
      plain({
        inequalityValues: [-1, -5],
        inequalityGradients: [
          [1, 1],
          [1, 0],
        ],
      }),
    );
    assert.ok(!isSpreadsheetErrorValue(step));
    assert.ok(Math.abs((step.d[0] ?? 0) - 0.5) < DIFFERENCE_TOLERANCE && Math.abs((step.d[1] ?? 0) - 0.5) < DIFFERENCE_TOLERANCE, String(step.d));
    assert.ok(Math.abs((step.inequalityMultipliers[0] ?? 0) - 0.5) < DIFFERENCE_TOLERANCE, String(step.inequalityMultipliers));
    assert.equal(step.inequalityMultipliers[1], 0);
    assert.equal(step.relaxation, 0);
  });

  it("gives an equality's multiplier either sign", () => {
    [1, -1].forEach((value) => {
      const step = subproblemStep(plain({ gradient: [0, 0], equalityValues: [value], equalityGradients: [[1, 0]] }));
      assert.ok(!isSpreadsheetErrorValue(step));
      assert.ok(Math.abs((step.equalityMultipliers[0] ?? 0) - value) < DIFFERENCE_TOLERANCE, String(step.equalityMultipliers));
    });
  });
});

describe("the step's subproblem where its rows conflict", () => {
  it("relaxes incompatible rows wholly, where no step meets them, and not at all where one does", () => {
    const apart = subproblemStep(
      plain({
        gradient: [0, 0],
        inequalityValues: [0.5, 0.5],
        inequalityGradients: [
          [1, 0],
          [-1, 0],
        ],
      }),
    );
    assert.ok(!isSpreadsheetErrorValue(apart));
    assert.ok(apart.relaxation > 1 - DIFFERENCE_TOLERANCE, String(apart.relaxation));
    const met = subproblemStep(
      plain({
        gradient: [0, 0],
        inequalityValues: [0.5, -1.5],
        inequalityGradients: [
          [1, 0],
          [-1, 0],
        ],
      }),
    );
    assert.ok(!isSpreadsheetErrorValue(met));
    assert.equal(met.relaxation, 0);
  });

  it("keeps the multiplier of a row a partly relaxed step holds", () => {
    // From x = 0.2 on f = x², g = 1 − x² ≤ 0 in [0, 2]: the step reaches the box (d = 1.8) with δ between 0 and 1,
    // and the relaxed row 0.96·(1 − δ) − 0.4·d = 0 holds there.
    const step = subproblemStep({
      curvature: identityFactor(1),
      gradient: [0.4],
      box: [{ lower: -0.2, upper: 1.8 }],
      inequalityValues: [0.96],
      inequalityGradients: [[-0.4]],
      equalityValues: [],
      equalityGradients: [],
    });
    assert.ok(!isSpreadsheetErrorValue(step));
    assert.ok(step.relaxation > 0 && step.relaxation < 1, String(step.relaxation));
    assert.ok((step.inequalityMultipliers[0] ?? 0) > 0, String(step.inequalityMultipliers));
  });

  it("answers the subproblem's error when even the relaxed one fails", () => {
    const step = subproblemStep(
      plain({
        curvature: factorOf([
          [1, 0],
          [0, -1],
        ]),
      }),
    );
    assert.equal(step, NUM_ERROR);
  });
});

/** min √(1 + ‖x − target‖²), an increasing function of the distance, over a·x ≤ b, from 0, and its exact answer:
 *  the Euclidean projection of target onto the half-space. */
function halfSpaceProjection(target: number[], normal: number[], rhs: number) {
  const excess = Math.max(dot(normal, target) - rhs, 0) / dot(normal, normal);
  const expected = target.map((entry, at) => entry - excess * (normal[at] ?? 0));
  const objective = (x: number[]): number => Math.sqrt(1 + x.reduce((total, entry, at) => total + (entry - (target[at] ?? 0)) ** 2, 0));
  const constraints: ConstraintSet = { linearInequalities: { coefficients: [normal], rhs: [rhs] }, linearEqualities: NO_ROWS };
  const box = target.map(() => ({ lower: -Infinity, upper: Infinity }));
  const found = constrainedMinimum({ objective, start: target.map(() => 0), box, constraints, evaluations: EVALUATIONS });
  return { found, expected, objective };
}

// Kraft's absolute tests can stop after a step that changes f by less than their accuracy while f is still a few times
// that above the projection's, as scipy's do (the general limit); this many shares leaves room over the worst measured.
const KRAFT_STOP_SHARES = 10;

/** The projection, or a point Kraft's absolute tests stop at, as scipy's do: f within KRAFT_STOP_SHARES of their accuracy. */
const assertProjected = (target: number[], normal: number[], rhs: number): void => {
  const { found, expected, objective } = halfSpaceProjection(target, normal, rhs);
  const context = JSON.stringify({ target, normal, rhs, found });
  assert.ok(!isSpreadsheetErrorValue(found) && found.converged, context);
  assert.ok(isNear(found.x, expected) || Math.abs(found.value - objective(expected)) < KRAFT_STOP_SHARES * KRAFT_ACCURACY, context);
};

describe("cases the generated programs once failed", () => {
  // At the optimum, on a bound, the search accepted a step of one rounding unit; Powell's damping turned the gradient's
  // difference noise over it into an entry of B near 4E11, and the next subproblem could not be solved (#NUM!).
  it("learns nothing from a step of rounding", () => {
    const q = [
      [0.9569281155960316, -0.4792354805209584, 0.15384539034996894],
      [-0.4792354805209584, 2.2796339997939605, -1.3575058535766746],
      [0.15384539034996894, -1.3575058535766746, 1.0253547661310862],
    ];
    const c = [-1.6406662273220718, 4.904250334948301, -3.9339805231429636];
    const bounds = [
      { lower: -1.2727647749707103, upper: 1.2771126786246896 },
      { lower: -0.9911225093528628, upper: 1.5089296051301062 },
      { lower: -Infinity, upper: Infinity },
    ];
    const exact = solveQuadraticProgram({ q, c, inequalities: NO_ROWS, equalities: NO_ROWS, bounds });
    assert.ok(!isSpreadsheetErrorValue(exact));
    const objective = (x: number[]): number =>
      0.5 *
        dot(
          x,
          q.map((row) => dot(row, x)),
        ) +
      dot(c, x);
    const constraints: ConstraintSet = { linearInequalities: NO_ROWS, linearEqualities: NO_ROWS };
    const found = constrainedMinimum({ objective, start: [0, 0, 0], box: bounds, constraints, evaluations: EVALUATIONS });
    assert.ok(!isSpreadsheetErrorValue(found) && found.converged, JSON.stringify(found));
    assert.ok(Math.abs(found.value - exact.fun) <= PROGRAM_TOLERANCE * scale(exact.fun), JSON.stringify({ found, exact }));
  });
});

describe("the restoration step", () => {
  const free: VariableBound[] = [
    { lower: -Infinity, upper: Infinity },
    { lower: -Infinity, upper: Infinity },
  ];
  const linearised = (inequalityValues: number[], equalityValues: number[]) => ({
    inequalityValues,
    inequalityGradients: inequalityValues.map(() => [0, 1]),
    equalityValues,
    equalityGradients: equalityValues.map(() => [1, 0]),
  });

  it("zeroes the missed rows' linearisations, leaving met inequalities alone", () => {
    assert.deepEqual(restorationStep(linearised([2], [1]), free), [-1, -2]);
    assert.deepEqual(restorationStep(linearised([-3], [1]), free), [-1, 0]);
  });

  it("keeps a fixed coordinate and the box", () => {
    const fixed: VariableBound[] = [
      { lower: 0, upper: 0 },
      { lower: -0.5, upper: Infinity },
    ];
    assert.deepEqual(restorationStep(linearised([2], [1]), fixed), [0, -0.5]);
  });

  it("is none when nothing is missed or nothing can move", () => {
    assert.equal(restorationStep(linearised([-1], []), free), null);
    assert.equal(
      restorationStep(linearised([2], []), [
        { lower: 0, upper: 0 },
        { lower: 1, upper: 1 },
      ]),
      null,
    );
  });
});

const baseSeed = Number(process.env["MINIMIZE_SLSQP_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const MAX_SIZE = 4;
const MAX_ROWS = 4;
const SPREAD = 2;
const COEFFICIENT_SPREAD = 5;
const CURVATURE_FLOOR = 0.1;
const EQUALITY_CHANCE = 0.3;
const BOX_CHANCE = 0.5;

const uniform = (random: Random, spread: number): number => (2 * random() - 1) * spread;
const vector = (random: Random, size: number, spread: number): number[] => Array.from({ length: size }, () => uniform(random, spread));
const count = (random: Random, most: number): number => Math.floor(random() * (most + 1));

/** A random strictly convex quadratic program that a random point meets, so its optimum is unique. */
function randomProgram(random: Random) {
  const size = 1 + count(random, MAX_SIZE - 1);
  const m = Array.from({ length: size }, () => vector(random, size, 1));
  const q = m.map((_, i) => m.map((__, j) => m.reduce((total, row) => total + (row[i] ?? 0) * (row[j] ?? 0), 0) + (i === j ? CURVATURE_FLOOR : 0)));
  const point = vector(random, size, SPREAD);
  const rows = (slack: () => number, total: number): LinearRows => {
    const coefficients = Array.from({ length: total }, () => vector(random, size, 1));
    return { coefficients, rhs: coefficients.map((row) => dot(row, point) + slack()) };
  };
  const inequalities = rows(() => random(), count(random, MAX_ROWS));
  const equalities = rows(() => 0, random() < EQUALITY_CHANCE ? 1 : 0);
  const bounds = point.map((at) =>
    random() < BOX_CHANCE ? { lower: at - SPREAD * random(), upper: at + SPREAD * random() } : { lower: -Infinity, upper: Infinity },
  );
  return { q, c: vector(random, size, COEFFICIENT_SPREAD), inequalities, equalities, bounds };
}

const rowsMiss = (rows: LinearRows, x: number[], equal: boolean): number =>
  rows.coefficients.reduce((most, row, at) => {
    const level = dot(row, x) - (rows.rhs[at] ?? 0);
    return Math.max(most, equal ? Math.abs(level) : level);
  }, 0);

// The scaled programs: f, each row and each variable are scaled by factors drawn across these decades either way.
const OBJECTIVE_DECADES = 6;
const ROW_DECADES = 3;
const VARIABLE_DECADES = 2;
// Units of f's rounding its evaluation can stack; a program whose minimum f cannot place to the tolerance is skipped.
const RESOLVE_MARGIN = 4;

const decade = (random: Random, spread: number): number => 10 ** uniform(random, spread);
const halfQuadratic = (q: Matrix, y: number[]): number =>
  0.5 *
  dot(
    y,
    q.map((row) => dot(row, y)),
  );

/** randomProgram with x = D·y, f scaled by s and each row by its own factor: the same minimum, ill-conditioned. */
function scaledProgram(random: Random) {
  const program = randomProgram(random);
  const variables = program.c.map(() => decade(random, VARIABLE_DECADES));
  const factor = decade(random, OBJECTIVE_DECADES);
  const scaledRows = (rows: LinearRows): LinearRows => {
    const factors = rows.rhs.map(() => decade(random, ROW_DECADES));
    return {
      coefficients: rows.coefficients.map((row, at) => row.map((entry, k) => (entry * (factors[at] ?? 1)) / (variables[k] ?? 1))),
      rhs: rows.rhs.map((level, at) => level * (factors[at] ?? 1)),
    };
  };
  const bounds = program.bounds.map((bound, at) => ({ lower: bound.lower * (variables[at] ?? 1), upper: bound.upper * (variables[at] ?? 1) }));
  const unscaled = (x: number[]): number[] => x.map((entry, at) => entry / (variables[at] ?? 1));
  const objective = (x: number[]): number => factor * (halfQuadratic(program.q, unscaled(x)) + dot(program.c, unscaled(x)));
  const constraints: ConstraintSet = { linearInequalities: scaledRows(program.inequalities), linearEqualities: scaledRows(program.equalities) };
  return { program, variables, factor, bounds, unscaled, objective, constraints };
}

/** Whether f's rounding still places each x_k to the tolerance: f's curvature along x_k is at least s·floor/(2·D_k²).
 *  As in the contract generator, so is the shift that rounding's slope over scipy's difference step √ε makes. So is
 *  the radius where a step's fall drops below Kraft's absolute acc, inside which scipy stops too (the fixture holds
 *  those programs against scipy itself). */
function resolvable(scaled: ReturnType<typeof scaledProgram>, x: number[]): boolean {
  const y = scaled.unscaled(x);
  const terms = scaled.factor * Math.max(1, Math.abs(halfQuadratic(scaled.program.q, y)) + Math.abs(dot(scaled.program.c, y)));
  const slopeNoise = RESOLVE_MARGIN * Math.sqrt(Number.EPSILON) * terms;
  return x.every((entry, at) => {
    const curvature = (scaled.factor * CURVATURE_FLOOR) / (2 * (scaled.variables[at] ?? 1) ** 2);
    const room = LOCATION_TOLERANCE * scale(entry);
    const kraftStop = Math.sqrt(KRAFT_ACCURACY / curvature);
    return Math.sqrt((RESOLVE_MARGIN * Number.EPSILON * terms) / curvature) <= room && slopeNoise / (2 * curvature) <= room && kraftStop <= room;
  });
}

// Kraft's first-order test can stop where the step's predicted change is below their accuracy while f is still a few
// times that above the minimum's, as scipy's does. A random seed may draw such a stop, so it is allowed this many
// shares; the pinned seeds allow it only at the trials where scipy was seen stopping at the same point.
const QP_STOP_SHARES = 4;

describe(`generated programs (seed ${baseSeed}; rerun with MINIMIZE_SLSQP_SEED=${baseSeed})`, () => {
  it("on scaled, ill-conditioned programs answers QUADPROG's optimum, a point Kraft's tests cannot tell from it, or #NUM!", () => {
    const placed: number[] = [];
    forTrials(baseSeed + 3, TRIALS, (random) => {
      const scaled = scaledProgram(random);
      const exact = solveQuadraticProgram(scaled.program);
      assert.ok(!isSpreadsheetErrorValue(exact), JSON.stringify(scaled.program));
      const x = exact.x.map((entry, at) => entry * (scaled.variables[at] ?? 1));
      if (!resolvable(scaled, x)) return;
      placed.push(1);
      const start = x.map(() => 0);
      const found = constrainedMinimum({ objective: scaled.objective, start, box: scaled.bounds, constraints: scaled.constraints, evaluations: EVALUATIONS });
      if (found === NUM_ERROR || (!isSpreadsheetErrorValue(found) && !found.converged)) return;
      assert.ok(!isSpreadsheetErrorValue(found), JSON.stringify({ scaled, found, x }));
      assert.ok(isNear(found.x, x) || Math.abs(found.value - scaled.objective(x)) < KRAFT_ACCURACY, JSON.stringify({ scaled, found, x }));
    });
    assert.ok(placed.length > 0, "no program was resolvable");
  });

  it("lands on QUADPROG's optimum of a convex quadratic program, meeting its rows", () => {
    assertLandsOnOptimum(baseSeed, () => QP_STOP_SHARES);
  });
});

// Per seed, the trials (counted from 1) whose program scipy's SLSQP at its default ftol also stops on, more than its
// accuracy above the minimum, at the point MINIMIZE stops at.
const KRAFT_STOPS = new Map([
  [32296, [4]],
  [546412, [29]],
  [929750, [26]],
]);

describe("generated programs at seeds where Kraft's tests stop short", () => {
  it("lands within Kraft's accuracy of QUADPROG's optimum, but at the trials scipy stops short at too", () => {
    KRAFT_STOPS.forEach((trials, seed) => assertLandsOnOptimum(seed, (trial) => (trials.includes(trial) ? QP_STOP_SHARES : 1)));
  });
});

/** MINIMIZE on TRIALS convex quadratic programs from seed lands on QUADPROG's optimum: f within Kraft's accuracy below
 *  it and within sharesAbove(trial) of that accuracy above it. */
function assertLandsOnOptimum(seed: number, sharesAbove: (trial: number) => number): void {
  const counter = { trial: 0 };
  forTrials(seed, TRIALS, (random) => {
    counter.trial += 1;
    const program = randomProgram(random);
    const objective = (x: number[]): number =>
      0.5 *
        dot(
          x,
          program.q.map((row) => dot(row, x)),
        ) +
      dot(program.c, x);
    const exact = solveQuadraticProgram(program);
    assert.ok(!isSpreadsheetErrorValue(exact), JSON.stringify(program));
    const constraints: ConstraintSet = { linearInequalities: program.inequalities, linearEqualities: program.equalities };
    const start = program.c.map(() => 0);
    const found = constrainedMinimum({ objective, start, box: program.bounds, constraints, evaluations: EVALUATIONS });
    assert.ok(!isSpreadsheetErrorValue(found) && found.converged, JSON.stringify({ program, found }));
    const tolerance = PROGRAM_TOLERANCE * scale(exact.fun);
    const context = JSON.stringify({ program, found, exact });
    assert.ok(found.value - exact.fun < sharesAbove(counter.trial) * KRAFT_ACCURACY && exact.fun - found.value < KRAFT_ACCURACY, context);
    assert.ok(
      rowsMiss(program.inequalities, found.x, false) <= tolerance && rowsMiss(program.equalities, found.x, true) <= tolerance,
      JSON.stringify({ program, found }),
    );
  });
}

describe(`generated programs with exact answers (seed ${baseSeed}; rerun with MINIMIZE_SLSQP_SEED=${baseSeed})`, () => {
  it("projects a point onto a half-space under a curved f: the point itself inside, t − (a·t − b)·a/‖a‖² outside", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const size = 1 + count(random, MAX_SIZE - 1);
      assertProjected(vector(random, size, SPREAD), vector(random, size, 1), uniform(random, SPREAD));
    });
  });

  it("answers #N/A for rows no point meets", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const size = 1 + count(random, MAX_SIZE - 1);
      const row = vector(random, size, 1);
      const level = uniform(random, SPREAD);
      // a·x ≤ level and −a·x ≤ −(level + gap): a·x would have to be both.
      const inequalities = { coefficients: [row, row.map((entry) => -entry)], rhs: [level, -(level + 0.5 + random())] };
      const constraints: ConstraintSet = { linearInequalities: inequalities, linearEqualities: NO_ROWS };
      const box = row.map(() => ({ lower: -Infinity, upper: Infinity }));
      const found = constrainedMinimum({ objective: (x) => dot(x, x), start: vector(random, size, SPREAD), box, constraints, evaluations: EVALUATIONS });
      assert.equal(found, NA_ERROR, JSON.stringify({ row, level }));
    });
  });
});
