// MINIMIZE and MAXIMIZE with linear constraints (method "slsqp"), checked against scipy 1.18.1's SLSQP
// (fixtures/minimize-constraints-reference.json, from tests/tools/generate_minimize_constraints_reference.py):
// f(x) agrees with scipy's tight run up to rounding, either way (lower would mean x misses the constraints),
// with x beside scipy's. The contract on scaled, ill-conditioned programs (fixtures/minimize-contract-reference.json,
// from tests/tools/generate_minimize_contract_reference.py [--seed N]): where scipy reaches the minimum the engine
// does, and elsewhere it answers what scipy's stopping would, or #NUM!. Then the argument rules both ways, the rules of the search, and generated properties
// against QUADPROG and an exact projection, which print their seed; rerun one with MINIMIZE_SLSQP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { chosenMethod } from "../../src/engine/functions/minimize-math.ts";
import type { LinearRows, VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { solveQuadraticProgram } from "../../src/engine/functions/quadratic-program-math.ts";
import { constrainedMinimum, type ConstraintSet } from "../../src/engine/functions/slsqp-math.ts";
import { subproblemStep, type SubproblemInput } from "../../src/engine/functions/slsqp-subproblem-math.ts";
import { restorationStep } from "../../src/engine/functions/slsqp-restoration-math.ts";
import { differencedJacobian } from "../../src/engine/functions/vector-difference-math.ts";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// How far the engine's objective may sit from scipy's tight run, either way, relative to max(1, |f|): rounding only.
const OBJECTIVE_SLACK = 1e-9;
// Where x must land beside scipy's tight run, relative to max(1, |x|): scipy's own x is only this close (its ftol is
// on f, and f is flat at a minimum).
const LOCATION_TOLERANCE = 1e-4;
// A derivative by differences agrees with the exact one to this share of max(1, |value|).
const DIFFERENCE_TOLERANCE = 1e-8;
// Too few evaluations for a whole search: the bound must hold with a sample at f's domain edge failing.
const EDGE_BUDGET = 6;
// A constant f large enough that summing its own values into a difference would round into a slope.
const CONSTANT_OBJECTIVE = 123456;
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

interface ContractCase {
  formula: string;
  x: number[];
  fun: number;
  scipy_kkt: boolean;
  scipy_success: boolean;
  scipy_x: number[];
}

const isContractCase = (value: unknown): value is ContractCase =>
  isObject(value) &&
  typeof field(value, "formula") === "string" &&
  isNumbers(field(value, "x")) &&
  typeof field(value, "fun") === "number" &&
  typeof field(value, "scipy_kkt") === "boolean" &&
  typeof field(value, "scipy_success") === "boolean" &&
  isNumbers(field(value, "scipy_x"));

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
 *  within Kraft's accuracy of the minimum's. */
const isWhereScipyStops = (answer: readonly unknown[], reference: ContractCase): boolean => {
  const value = answer[reference.x.length];
  return (reference.scipy_success && isNear(answer, reference.scipy_x)) || (typeof value === "number" && Math.abs(value - reference.fun) < KRAFT_ACCURACY);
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

  it("takes no argument past b_eq, and answers the objective's error at the start", () => {
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , ${equality}, LAMBDA(p, SUM(p)-1))`), ["#ERROR!"]);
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

  it("solves a B whose diagonal spans many decades, which QUADPROG alone reads as flat", () => {
    const steep = [
      [2e11, 0],
      [0, 2],
    ];
    const step = subproblemStep(plain({ hessian: steep, gradient: [2e11, 2], inequalityValues: [-1], inequalityGradients: [[1, 0]] }));
    assert.ok(!isSpreadsheetErrorValue(step));
    assert.deepEqual(step.d, [-1, -1]);
    assert.deepEqual(step.inequalityMultipliers, [0]);
    const boxed = subproblemStep(
      plain({
        hessian: steep,
        gradient: [2e11, 2],
        box: [
          { lower: -0.5, upper: 1 },
          { lower: -Infinity, upper: Infinity },
        ],
      }),
    );
    assert.ok(!isSpreadsheetErrorValue(boxed));
    assert.deepEqual(boxed.d, [-0.5, -1]);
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

  it("keeps the multiplier of a row a partly relaxed step holds", () => {
    // From x = 0.2 on f = x², g = 1 − x² ≤ 0 in [0, 2]: the step reaches the box (d = 1.8) with δ between 0 and 1,
    // and the relaxed row 0.96·(1 − δ) − 0.4·d = 0 holds there.
    const step = subproblemStep({
      hessian: [[1]],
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
        hessian: [
          [1, 0],
          [0, -1],
        ],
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
  return { found, expected };
}

const assertProjected = (target: number[], normal: number[], rhs: number): void => {
  const { found, expected } = halfSpaceProjection(target, normal, rhs);
  const context = JSON.stringify({ target, normal, rhs, found });
  assert.ok(!isSpreadsheetErrorValue(found) && found.converged, context);
  found.x.forEach((entry, at) => assert.ok(Math.abs(entry - (expected[at] ?? 0)) <= PROGRAM_TOLERANCE * scale(expected[at] ?? 0), context));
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

/** The formula's x and f(x) within `tolerance` (relative past 1) of the expected ones. */
function assertLandsOn(formula: string, expectedX: number[], expectedValue: number, tolerance = LOCATION_TOLERANCE): void {
  const answer = spilled(formula);
  assert.ok(isNumbers(answer), `${formula}: ${String(answer)}`);
  expectedX.forEach((expected, at) =>
    assert.ok(Math.abs((answer[at] ?? Number.NaN) - expected) <= tolerance * scale(expected), `${formula}: ${String(answer)}`),
  );
  assert.ok(Math.abs((answer[expectedX.length] ?? Number.NaN) - expectedValue) <= tolerance * scale(expectedValue), `${formula}: ${String(answer)}`);
}

describe("cases the review once found", () => {
  it("does not stop where the step's change in f cancels to 0 but the step is long", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,INDEX(p,1)+0.01*INDEX(p,2)),{0,0},-1,1,,,,{0.000005,0},5E-10)", [0.0001, -1], -0.0099, DIFFERENCE_TOLERANCE);
  });

  it("samples differences inside the box even where the room left rounds", () => {
    const seen: number[] = [];
    const watched = (x: number[]): number[] => {
      seen.push(x[0] ?? Number.NaN);
      return [x[0] ?? 0];
    };
    differencedJacobian(watched, [-0.000001], [-0.000001], [{ lower: -0.000001, upper: 0.0000001 }]);
    assert.ok(
      seen.every((at) => at >= -0.000001 && at <= 0.0000001),
      String(seen),
    );
  });

  it("judges each constraint's miss on its own, so a repeated row does not double it", () => {
    const once = spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0},0,0,,1,-7E-10)");
    assert.ok(isNumbers(once), String(once));
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0},0,0,,{1;1},{-7E-10;-7E-10})").slice(0, 2), once.slice(0, 2));
  });

  it("keeps two distinct exact equalities however close", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1;1,1.00000015},{1;1})", [1, 0], 1);
  });

  it("answers #N/A for contradictory rows even where f falls along a free coordinate", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0.00001*SUMSQ(p)+INDEX(p,2)),{0.5,0},,,,{1,0;-1,0},{0;-1})"), ["#N/A"]);
  });

  it("measures a row's miss exactly, so large terms neither cancel it nor make dependent rows disagree", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,1,1,1,1},1,1,,{18000000,18000000,1.000000003,-18000000,-18000000},1)"), ["#N/A"]);
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{2,3},,,,,,{1,2;7,14},{1;7})", [0.2, 0.4], 0.2);
  });

  it("differences f one-sidedly where the other side is outside its domain", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,IF(p<0,NA(),(p-1)^2)),{0},,,,-1,0)", [1], 0);
    const free = [{ lower: -Infinity, upper: Infinity }];
    const rightOnly = (x: number[]): number[] => [(x[0] ?? 0) < 0 ? Infinity : 3 * (x[0] ?? 0)];
    const slope = differencedJacobian((x) => (Number.isFinite(rightOnly(x)[0]) ? rightOnly(x) : NUM_ERROR), [0], [0], free);
    assert.ok(!isSpreadsheetErrorValue(slope) && Math.abs((slope[0]?.[0] ?? 0) - 3) < DIFFERENCE_TOLERANCE, String(slope));
    assert.equal(
      differencedJacobian(() => NUM_ERROR, [0], [0], free),
      NUM_ERROR,
    );
    assertLandsOn("=MINIMIZE(LAMBDA(p,IF(ABS(p-5E-6)>5E-6,NA(),-p)),{0},,,,{1;-1},{9E-6;0})", [9e-6], -9e-6);
    assertLandsOn("=MINIMIZE(LAMBDA(p,IF(p>1E-5,NA(),-p)),{0},0,,,1,9E-6)", [9e-6], -9e-6);
  });

  it("stops where no search could measure a decrease in f, and not before", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,100000*SUMSQ(p)),{0,0},0,10,,{-1,-1},-1)", [0.5, 0.5], 50000);
    assertLandsOn("=MINIMIZE(LAMBDA(p,1000000+(p-1)^2),{1},1,,,1,2)", [1], 1000000);
    assertLandsOn("=MINIMIZE(LAMBDA(p,0.000001*SUMSQ(p-{3,4})),{0,0},,,,{1,1},1)", [0, 1], 0.000018);
    assertLandsOn("=MINIMIZE(LAMBDA(p,10000*SUMSQ(p)),{0,0},,,,,,{3,4},1)", [0.12, 0.16], 400);
    assertLandsOn("=MINIMIZE(LAMBDA(p,100000*SUMSQ(p)),{0,0},,,,{-3,-4},-1)", [0.12, 0.16], 4000);
    assertLandsOn("=MINIMIZE(LAMBDA(p,1E8*SUMSQ(p)),{0,0},,,,,,{3,4},1)", [0.12, 0.16], 4000000);
    assertLandsOn("=MINIMIZE(LAMBDA(p,1E-8*SUMSQ(p-{30,40})),{0,0},,,,{1,1},1)", [-4.5, 5.5], 2 * 1e-8 * 34.5 ** 2);
    const farFromIt = spilled("=MINIMIZE(LAMBDA(p,p^10),30,,,,1,31)");
    assert.ok(farFromIt[0] !== 30, `a search whose halvings never came near x is no proof: ${JSON.stringify(farFromIt)}`);
  });

  it("starts B afresh where its learned curvature leaves the subproblem no solution", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,0.001*INDEX(p,1)+20000*INDEX(p,2)^2),{0,1},,,,{-1,0},1000)", [-1000, 0], -1);
  });

  it("stops at its minimum where large terms of f cancel and leave its gradient noisy", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,1000000*(INDEX(p,1)+INDEX(p,2)-1)+(INDEX(p,2)-1)^2),{0,1},,,,,,{1,1},1)", [0, 1], 0);
  });

  it("stops on each coordinate's own scale, not the largest one's", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(x,520*(INDEX(x,1,2)-1)^2),{300000000,0},,,,,,{1,0},300000000)", [300000000, 1], 0);
  });

  it("does not take real curvature in the line search for rounding, and leaves the start", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(x,10000000000000*INDEX(x,1,1)^2+(INDEX(x,1,2)-2)^2),{1E-10,0},,,,{0,1},1)", [0, 1], 1);
  });

  it("learns curvature from short steps too, so a steep f reaches its equality within the budget", () => {
    const scale = 1e10 + 1;
    assertLandsOn("=MINIMIZE(LAMBDA(x,1000000000*SUMSQ(x)),{0,0},,,,,,{100000,1},1)", [1e5 / scale, 1 / scale], 1e9 / scale);
  });

  it("checks for descent before answering, so a kink in f does not pass for a minimum", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,100*((INDEX(p,1)+1-INDEX(p,2)/20)^2+INDEX(p,2)/20+1E10*MAX(0,INDEX(p,1)-8E-6)^2)),{0,20},,,,,,{0,1},0)", [-1, 0], 0);
  });

  it("lands where an equality fixes a coordinate of far larger curvature", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2+1E12*INDEX(p,2)^2),{0,0},,,,,,{0,1},0)", [1, 0], 0);
  });

  it("lands where nothing fixes the coordinate of far larger curvature", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,1E11*INDEX(p,1)^2+INDEX(p,2)^2),{1,1},,,,{1,0},2)", [0, 0], 0);
  });

  it("differences f again with a shorter step before a stalled point is unconverged", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUM(p)+1E11*MAX(0,INDEX(p,1)-2*INDEX(p,2))^3),{0,0},,,,{0,-1},1,{1,-2},0)", [-2, -1], -3);
  });

  it("stops where f's differences vanish at a kink, as scipy does (a documented limit)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0.001*(MAX(p)-0.5*SUM(p))),{0,0,0},,,,{1,1,1},3)").slice(0, 4), [0, 0, 0, 0]);
  });

  it("stops at a start that is already the minimum, with a hundred coordinates, within the budget", () => {
    const answer = spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),SEQUENCE(1,100,0,0),,,,SEQUENCE(1,100,1,0),1)");
    assert.deepEqual(
      answer.slice(0, 101),
      Array.from({ length: 101 }, () => 0),
    );
  });

  it("evaluates nothing on a budget too small to start", () => {
    const calls = { count: 0 };
    const objective = ([x = 0]: number[]): number => {
      calls.count += 1;
      return x * x;
    };
    const constraints: ConstraintSet = { linearInequalities: { coefficients: [[1]], rhs: [2] }, linearEqualities: { coefficients: [], rhs: [] } };
    const found = constrainedMinimum({ objective, start: [1], box: [{ lower: 0, upper: 2 }], constraints, evaluations: 0 });
    assert.ok(!isSpreadsheetErrorValue(found) && !found.converged && found.evaluations === 0 && calls.count === 0, JSON.stringify(found));
  });

  it("stops where the learned curvature's step is short, which the identity's can overshoot", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,10000*INDEX(p,1)^2+INDEX(p,2)^2),{1,1},,,,,,{3,1},1)", [3 / 10009, 10000 / 10009], 10000 / 10009);
    assertLandsOn("=MINIMIZE(LAMBDA(p,10000*INDEX(p,1)^2+INDEX(p,2)^2),{2,2},,,,,,{3,2},1)", [3 / 40009, 20000 / 40009], 10000 / 40009);
  });

  it("takes no further sample at f's domain edge, so the budget holds", () => {
    const calls = { count: 0 };
    const objective = ([x = 0]: number[]): number => {
      calls.count += 1;
      return x < 0 ? Infinity : x;
    };
    const constraints: ConstraintSet = { linearInequalities: { coefficients: [[-1]], rhs: [0] }, linearEqualities: { coefficients: [], rhs: [] } };
    const found = constrainedMinimum({ objective, start: [1], box: [{ lower: -Infinity, upper: Infinity }], constraints, evaluations: EDGE_BUDGET });
    assert.ok(!isSpreadsheetErrorValue(found) && found.evaluations <= EDGE_BUDGET && calls.count <= EDGE_BUDGET, JSON.stringify(found));
  });

  it("finds no slope in a constant f differenced one-sidedly at a bound", () => {
    assert.deepEqual(
      differencedJacobian(() => [CONSTANT_OBJECTIVE], [1], [CONSTANT_OBJECTIVE], [{ lower: 1, upper: Infinity }]),
      [[0]],
    );
    assertLandsOn("=MINIMIZE(LAMBDA(p,123456),{1},1,,,1,2)", [1], CONSTANT_OBJECTIVE);
  });

  it("answers #NUM!, not #N/A, when the rows' miss falls only where f is not finite", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,IF(INDEX(p,1)<INDEX(p,2),1/0,SUMSQ(p))),{0,0},,,,{0,-1},-1)"), ["#NUM!"]);
  });

  it("stays within its evaluation budget, inside the line search too", () => {
    const budget = 7;
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: -Infinity, upper: Infinity }],
      objective: ([x = 0]) => (x > 0.1 ? Infinity : (x - 1) ** 2),
      constraints: { linearEqualities: NO_ROWS, linearInequalities: NO_ROWS },
      evaluations: budget,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && found.evaluations <= budget && !found.converged, JSON.stringify(found));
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

/** Whether f's rounding still places each x_k to the tolerance: f's curvature along x_k is at least s·floor/(2·D_k²). */
function resolvable(scaled: ReturnType<typeof scaledProgram>, x: number[]): boolean {
  const y = scaled.unscaled(x);
  const terms = scaled.factor * Math.max(1, Math.abs(halfQuadratic(scaled.program.q, y)) + Math.abs(dot(scaled.program.c, y)));
  return x.every((entry, at) => {
    const curvature = (scaled.factor * CURVATURE_FLOOR) / (2 * (scaled.variables[at] ?? 1) ** 2);
    return Math.sqrt((RESOLVE_MARGIN * Number.EPSILON * terms) / curvature) <= LOCATION_TOLERANCE * scale(entry);
  });
}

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
