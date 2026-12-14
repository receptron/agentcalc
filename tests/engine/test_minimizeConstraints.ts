// MINIMIZE and MAXIMIZE with constraints (method "slsqp"), checked against scipy 1.18.1's SLSQP
// (fixtures/minimize-constraints-reference.json, from tests/tools/generate_minimize_constraints_reference.py):
// f(x) agrees with scipy's tight run up to rounding, either way (lower would mean x misses the constraints),
// with x beside scipy's. Then the argument rules both ways, the rules of the search, and generated properties
// against QUADPROG and an exact projection, which print their seed; rerun one with MINIMIZE_SLSQP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { constraintAnswer } from "../../src/engine/functions/minimize-constraint-args.ts";
import { chosenMethod } from "../../src/engine/functions/minimize-math.ts";
import type { LinearRows, VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { solveQuadraticProgram } from "../../src/engine/functions/quadratic-program-math.ts";
import { constrainedMinimum, type ConstraintSet } from "../../src/engine/functions/slsqp-math.ts";
import { subproblemStep, type SubproblemInput } from "../../src/engine/functions/slsqp-subproblem-math.ts";
import { differencedJacobian } from "../../src/engine/functions/vector-difference-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// How far the engine's objective may sit from scipy's tight run, either way, relative to max(1, |f|): rounding only.
const OBJECTIVE_SLACK = 1e-9;
// Where x must land beside scipy's tight run, relative to max(1, |x|): scipy's own x is only this close (its ftol is
// on f, and f is flat at a minimum).
const LOCATION_TOLERANCE = 1e-4;
// A derivative by differences agrees with the exact one to this share of max(1, |value|).
const DIFFERENCE_TOLERANCE = 1e-8;
// The generated programs: the engine's f beside QUADPROG's, and the constraints met, to this share of max(1, |f|).
const PROGRAM_TOLERANCE = 1e-7;
const EVALUATIONS = 100000;

interface FeasibleCase {
  formula: string;
  infeasible: false;
  x_best: number[];
  fun_best: number;
}

interface InfeasibleCase {
  formula: string;
  infeasible: true;
}

const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");

const isReferenceCase = (value: unknown): value is FeasibleCase | InfeasibleCase => {
  if (!isObject(value) || typeof field(value, "formula") !== "string") return false;
  if (field(value, "infeasible") === true) return true;
  return field(value, "infeasible") === false && isNumbers(field(value, "x_best")) && typeof field(value, "fun_best") === "number";
};

const cases = referenceCases("minimize-constraints-reference.json", isReferenceCase);
const scale = (value: number): number => Math.max(1, Math.abs(value));
const spilled = (formula: string): unknown[] => spilledBeside(formula, [[""]]).flat();
const dot = (a: number[], b: number[]): number => a.reduce((total, value, at) => total + value * (b[at] ?? 0), 0);
const NO_ROWS: LinearRows = { coefficients: [], rhs: [] };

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
      assert.ok(Math.abs(value - reference.fun_best) <= OBJECTIVE_SLACK * scale(reference.fun_best), `f ${value} against ${reference.fun_best}`);
      x.forEach((entry, at) => {
        const expected = reference.x_best[at] ?? Number.NaN;
        assert.ok(Math.abs(entry - expected) <= LOCATION_TOLERANCE * scale(expected), `x ${String(x)} against ${String(reference.x_best)}`);
      });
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
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , , , , )`), spilled(`=MINIMIZE(${objective}, {3,-1})`));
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

  it("answers a constraint LAMBDA's own error at the start, and #VALUE! for one that answers no number", () => {
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , , , LAMBDA(p, 1/0))`), ["#DIV/0!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , , , , LAMBDA(p, "one"))`), ["#VALUE!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , , , 5)`), ["#VALUE!"]);
    // The objective's error comes first.
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p, NA()), {3,-1}, , , , , , , , LAMBDA(p, 1/0))`), ["#N/A"]);
  });

  it("is #VALUE! when a constraint LAMBDA changes how many values it answers", () => {
    // IF would broadcast its scalar side to the array's shape; TAKE answers one value up to 1 and two past it.
    const changing = "LAMBDA(p, TAKE({1,1}*(INDEX(p,1)-5), 1, IF(INDEX(p,1)>1, 2, 1)))";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p, (INDEX(p,1)-3)^2), {0}, , , , , , , , ${changing})`), ["#VALUE!"]);
    const steady = "LAMBDA(p, TAKE({1,1}*(INDEX(p,1)-5), 1, 2))";
    assert.ok(isNumbers(spilled(`=MINIMIZE(LAMBDA(p, (INDEX(p,1)-3)^2), {0}, , , , , , , , ${steady})`)));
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

  it("reads a constraint LAMBDA's answer as its numbers in reading order", () => {
    assert.deepEqual(constraintAnswer(3), [3]);
    assert.deepEqual(
      constraintAnswer([
        [1, 2],
        [3, 4],
      ]),
      [1, 2, 3, 4],
    );
    assert.equal(constraintAnswer(DIV_ZERO_ERROR), DIV_ZERO_ERROR);
    assert.equal(constraintAnswer([[1, NA_ERROR]]), NA_ERROR);
    assert.equal(constraintAnswer("one"), VALUE_ERROR);
    assert.equal(constraintAnswer([[1, "one"]]), VALUE_ERROR);
    assert.equal(constraintAnswer([[1, true]]), VALUE_ERROR);
    assert.equal(constraintAnswer([]), VALUE_ERROR);
  });

  it("differences a vector function to second order, inside the box and toward its room at an edge", () => {
    const f = (x: number[]): number[] => [(x[0] ?? 0) ** 2, (x[0] ?? 0) * (x[1] ?? 0)];
    const free: VariableBound[] = [
      { lower: -Infinity, upper: Infinity },
      { lower: -Infinity, upper: Infinity },
    ];
    const close = (found: Matrix | typeof NUM_ERROR, expected: Matrix): void => {
      assert.ok(!isSpreadsheetErrorValue(found));
      found.forEach((row, i) =>
        row.forEach((entry, k) => assert.ok(Math.abs(entry - (expected[i]?.[k] ?? 0)) <= DIFFERENCE_TOLERANCE * scale(entry), `${i},${k}`)),
      );
    };
    close(differencedJacobian(f, [1, 2], f([1, 2]), free), [
      [2, 0],
      [2, 1],
    ]);
    const seen: number[][] = [];
    const watched = (x: number[]): number[] => {
      seen.push(x);
      return f(x);
    };
    const edge: VariableBound[] = [
      { lower: 1, upper: Infinity },
      { lower: 2, upper: 2 },
    ];
    close(differencedJacobian(watched, [1, 2], f([1, 2]), edge), [
      [2, 0],
      [2, 0],
    ]);
    assert.ok(
      seen.every(([first, second]) => (first ?? 0) >= 1 && second === 2),
      "never steps out of the box",
    );
    assert.equal(
      differencedJacobian(() => NUM_ERROR, [1], [0], [{ lower: -Infinity, upper: Infinity }]),
      NUM_ERROR,
    );
  });
});

describe("the step's subproblem", () => {
  const plain = (overrides: Partial<SubproblemInput>): SubproblemInput => ({
    hessian: [
      [1, 0],
      [0, 1],
    ],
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

  it("answers the subproblem's error when even the relaxed one fails", () => {
    const step = subproblemStep(
      plain({
        hessian: [
          [1, 0],
          [0, -1],
        ],
      }),
    );
    assert.equal(step, NUM_ERROR);
  });
});

/** min ‖x − target‖² over ‖x‖ ≤ radius, from 0, and its exact answer. */
function ballProjection(target: number[], radius: number) {
  const length = Math.sqrt(dot(target, target));
  const expected = length <= radius ? target : target.map((entry) => (radius * entry) / length);
  const objective = (x: number[]): number => x.reduce((total, entry, at) => total + (entry - (target[at] ?? 0)) ** 2, 0);
  const constraints: ConstraintSet = { linearInequalities: NO_ROWS, linearEqualities: NO_ROWS, inequalities: (x) => [dot(x, x) - radius ** 2] };
  const box = target.map(() => ({ lower: -Infinity, upper: Infinity }));
  const found = constrainedMinimum({ objective, start: target.map(() => 0), box, constraints, evaluations: EVALUATIONS });
  return { found, expected };
}

const assertProjected = (target: number[], radius: number): void => {
  const { found, expected } = ballProjection(target, radius);
  assert.ok(!isSpreadsheetErrorValue(found) && found.converged, JSON.stringify({ target, radius, found }));
  found.x.forEach((entry, at) =>
    assert.ok(Math.abs(entry - (expected[at] ?? 0)) <= PROGRAM_TOLERANCE * scale(radius), JSON.stringify({ target, radius, found })),
  );
};

describe("cases the generated programs once failed", () => {
  // Just outside the ball, a penalty weight equal to |λ| changed the penalty along d by only −dᵀBd, below rounding:
  // no step could lower it, and a step back to the same point was accepted until the iteration cap (or #NUM!).
  it("moves a point just outside a constraint onto it", () => {
    assertProjected([1.0552710862830281, -1.6185406669974327, 1.2290896559134126], 1.3084336020983756);
    assertProjected([-0.884437725879252, 1.993146225810051, -1.9450979251414537, -0.5957511598244309], 2.017011766321957);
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

describe(`generated programs (seed ${baseSeed}; rerun with MINIMIZE_SLSQP_SEED=${baseSeed})`, () => {
  it("lands on QUADPROG's optimum of a convex quadratic program, meeting its rows", () => {
    forTrials(baseSeed, TRIALS, (random) => {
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
      assert.ok(Math.abs(found.value - exact.fun) <= tolerance, JSON.stringify({ program, found, exact }));
      assert.ok(
        rowsMiss(program.inequalities, found.x, false) <= tolerance && rowsMiss(program.equalities, found.x, true) <= tolerance,
        JSON.stringify({ program, found }),
      );
    });
  });

  it("projects a point onto a ball: the point itself inside, r·t/‖t‖ outside", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const size = 1 + count(random, MAX_SIZE - 1);
      assertProjected(vector(random, size, SPREAD), 0.5 + random() * SPREAD);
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
