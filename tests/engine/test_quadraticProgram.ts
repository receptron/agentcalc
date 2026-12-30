// QUADPROG, which Excel and Google Sheets do not have. Checked against cvxpy 1.9.4 with Clarabel (fixtures/
// quadratic-program-reference.json, from tests/tools/generate_quadratic_program_reference.py): the status always, the
// objective at an optimum, and x where Q is positive definite (the minimiser is unique there). Then the argument rules
// both ways, and generated properties, which print their seed; rerun one with QUADPROG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, seededRandom, type Random } from "./seededRandom.ts";
import { dot, drawn, generatedProblem, small, transposed } from "./quadraticProgramGenerator.ts";
import { boundedLeastSquares } from "../../src/engine/functions/bounded-least-squares-math.ts";
import { assertClose, objective, scaleOf, SLACK } from "./quadraticProgramChecks.ts";
import { checkAgainstExact, GENERATED_CHECKS } from "./quadraticProgramVerdict.ts";
import { roundedVertex, roundedVertexPoint } from "./quadraticProgramFixtures.ts";
import {
  solveQuadraticProgram,
  type QuadraticOptimum,
  type QuadraticProgramSpec,
  type SolveOptions,
} from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isNumbers } from "./fixtureGuards.ts";

// Clarabel stops at its own tolerance; relative to max(1, |value|). Its x is looser than its objective: where the
// objective is flat to first order, an objective error δ leaves x off by about √δ.
const PINNED = 1e-9;
const PINNED_X = 1e-5;
const SEED = Number(process.env["QUADPROG_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// QUADPROG solves its own program as given, so it may certify an exact KKT point (quadratic-programming.ts).
const AS_QUADPROG: SolveOptions = { certifyRoundingRelease: true };
// How far a generated optimum may leave a constraint, break a KKT condition, or lose to a sampled point, per unit scale.
const SAMPLED_POINTS = 20;
// The seed roundedVertex was drawn from.
const ROUNDED_VERTEX_SEED = 925807;

interface ReferenceCase {
  label: string;
  formula: string;
  status: string;
  fun?: number;
  x?: number[];
  unique?: boolean;
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "status") === "string" &&
  (Reflect.get(value, "status") !== "optimal" ||
    (typeof Reflect.get(value, "fun") === "number" && isNumbers(Reflect.get(value, "x")) && typeof Reflect.get(value, "unique") === "boolean"));

const cases = referenceCases("quadratic-program-reference.json", isReferenceCase);
const spilled = (formula: string): CellValue[] => spilledBeside(formula, [[""]]).flat();
const near = (actual: CellValue | undefined, expected: number, share = PINNED): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= share * Math.max(1, Math.abs(expected));
const ERROR_OF_STATUS: Record<string, string> = { infeasible: NA_ERROR.code, unbounded: NUM_ERROR.code };

function checkReference(each: ReferenceCase): void {
  const answer = spilled(each.formula);
  if (each.status !== "optimal") {
    assert.deepEqual(answer, [ERROR_OF_STATUS[each.status]]);
    return;
  }
  const x = each.x ?? [];
  assert.equal(answer.length, x.length + 1, JSON.stringify(answer));
  assert.ok(near(answer[x.length], each.fun ?? Number.NaN), `objective ${String(answer[x.length])} vs ${String(each.fun)}`);
  if (each.unique !== true) return;
  x.forEach((value, at) => assert.ok(near(answer[at], value, PINNED_X), `x${at}: ${String(answer[at])} vs ${value}`));
}

describe("QUADPROG against cvxpy 1.9.4 (Clarabel)", () => {
  cases.forEach((each) => {
    it(each.label, () => checkReference(each));
  });
  it("holds unique, non-unique, infeasible and unbounded cases", () => {
    const has = (check: (each: ReferenceCase) => boolean): boolean => cases.some(check);
    assert.ok(has((each) => each.unique === true) && has((each) => each.unique === false));
    assert.ok(has((each) => each.status === "infeasible") && has((each) => each.status === "unbounded"));
  });
});

describe("QUADPROG's arguments", () => {
  it("spill x, then the objective, down a column when c is one, else along a row", () => {
    assert.deepEqual(spilled("=QUADPROG({2,0;0,2}, {-2,-4})"), [1, 2, -5]);
    assert.deepEqual(
      spilledBeside("=QUADPROG({2,0;0,2}, {-2;-4})", [[""], [""], [""]]).map((row) => row.filter((cell) => cell !== "")),
      [[1], [2], [-5]],
    );
  });

  it("read blank cells as 0, left-out rows as none, and LINPROG's bounds", () => {
    assert.deepEqual(
      spilledBeside("=QUADPROG(A1:B2, {-2,-4})", [
        [2, ""],
        ["", 2],
      ])
        .flat()
        .filter((cell) => cell !== ""),
      [1, 2, -5],
    );
    assert.deepEqual(spilled('=QUADPROG({2,0;0,2}, {2,-4}, , , , , {"-inf","inf"})'), [-1, 2, -5]);
    assert.deepEqual(spilled("=QUADPROG({2,0;0,2}, {2,-4})"), [0, 2, -4]);
    assert.deepEqual(spilled("=QUADPROG({2,0;0,2}, {-2,-4}, , , , , {0,1;0,1})"), [1, 1, -4]);
    assertClose("=QUADPROG({2,0;0,2}, {-2,-4}, , , {1,1}, 1)", [0, 1, -3]);
  });

  it("take the issue's minimum-variance formula over a range of returns", () => {
    const returns = [
      [0.01, 0.02, -0.01],
      [0.03, -0.01, 0.0],
      [-0.02, 0.01, 0.02],
      [0.0, 0.03, -0.02],
    ];
    const answer = spilledBeside("=QUADPROG(2*COVMATRIX(A1:C4), {0,0,0}, , , {1,1,1}, 1, {0,1})", returns)
      .flat()
      .filter((cell) => cell !== "");
    assert.equal(answer.length, 4, JSON.stringify(answer));
    const weights = answer.slice(0, 3).map(Number);
    assert.ok(Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 1) < SLACK && weights.every((weight) => weight >= 0 && weight <= 1));
  });
});

describe("QUADPROG's errors", () => {
  it("answer #VALUE! when sizes disagree, Q is not square or not symmetric, or a cell is text", () => {
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {1,2,3})"), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0,0;0,1,0}, {1,2})"), VALUE_ERROR.code);
    assert.equal(formulaValue('=QUADPROG({1,0;0,1}, {0,1}, , , , , {"inf","inf"})'), VALUE_ERROR.code);
    assert.equal(formulaValue('=QUADPROG({1,0;0,1}, {0,1}, , , , , {"-inf","-inf"})'), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,2;0,1}, {0,0})"), VALUE_ERROR.code);
    assert.equal(formulaValue('=QUADPROG({1,"a";0,1}, {0,0})'), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {0,0}, {1,1}, {1;2})"), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {0,0}, {1,1})"), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {0,0}, , , , , {1,2,3})"), VALUE_ERROR.code);
  });

  it("answer an error cell's own error", () => {
    assert.deepEqual(
      spilledBeside("=QUADPROG(A1:B2, {0,0})", [
        [1, 0],
        [0, "=NA()"],
      ])
        .flat()
        .filter((cell) => cell !== ""),
      ["#N/A"],
    );
    assert.deepEqual(
      spilledBeside("=QUADPROG({1,0;0,1}, A1:B1)", [[1, "=1/0"]])
        .flat()
        .filter((cell) => cell !== ""),
      ["#DIV/0!"],
    );
  });

  it("read a blank bound as no bound, from a reference or from a call such as TAKE", () => {
    const rows = [[0, ""]];
    const answer = (formula: string): CellValue[] => spilledBeside(formula, rows).flat();
    assert.deepEqual(answer("=QUADPROG(1, -2, , , , , A1:B1)"), [2, -2]);
    assert.deepEqual(answer("=QUADPROG(1, -2, , , , , TAKE(A1:B1,1))"), [2, -2]);
    assert.deepEqual(answer("=QUADPROG(0, -1, , , , , TAKE(A1:B1,1))"), ["#NUM!"]);
    assert.deepEqual(answer("=QUADPROG(1, 2, , , , , TAKE(A1:B1,1))"), [0, 0]);
  });

  it("answer #NUM! for an indefinite Q or an unbounded program, #N/A for an infeasible one", () => {
    assert.equal(formulaValue("=QUADPROG({1,2;2,1}, {0,0})"), NUM_ERROR.code);
    assert.equal(formulaValue("=QUADPROG(-1, 0, , , , , {-1,1})"), NUM_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({0,0;0,0}, {-1,-1})"), NUM_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {0,0}, {1,1}, {-1})"), NA_ERROR.code);
    assert.equal(formulaValue("=QUADPROG(1, 0, , , , , {2,1})"), NA_ERROR.code);
  });
});

describe("QUADPROG under rounding", () => {
  it("keep x exactly on a bound that a row holds it at too", () => {
    // 2·x1 + x2 ≤ 7 and x2 ≤ 1 both hold x2 at 1 once x1 = 3; through the row's arithmetic x2 came out 1 + 2⁻⁵².
    assert.deepEqual(spilled("=QUADPROG({9,0;0,0}, {-3,-4}, {2,1;4,-5}, {7;18}, , , {3,4;-3,1})"), [3, 1, 27.5]);
  });

  it("accept a semidefinite Q whose rounding leaves an eigenvalue just below 0", () => {
    // [[1, 1+ε], [1+ε, 1]] has eigenvalues 2+ε and −ε: within rounding of semidefinite. The optimum, x = (2, −2), is −2.
    const answer = solveQuadraticProgram(
      spec(
        [
          [1, 1 + Number.EPSILON],
          [1 + Number.EPSILON, 1],
        ],
        [-1, 0],
        [-2, -2],
        [2, 2],
      ),
    );
    assert.ok(!isSpreadsheetErrorValue(answer) && near(answer.fun, -2), JSON.stringify(answer));
  });

  it("answer a degenerate vertex at its exact optimum, not a step of rounding past it", () => {
    // Seed 169072's program: two equalities, both x0 and x1 at their upper bounds and the second row all meet at
    // (−2, −2, 3); a step to that row shorter than its own rounding moved x off the vertex, past the verdict.
    const program: QuadraticProgramSpec = {
      q: [
        [27, 1, 24],
        [1, 31, -18],
        [24, -18, 35],
      ],
      c: [0, -2, 5],
      inequalities: {
        coefficients: [
          [4, 0, 2],
          [-5, 5, 2],
          [4, 4, 5],
        ],
        rhs: [1, 6, 0],
      },
      equalities: {
        coefficients: [
          [-3, 0, 2],
          [3, 4, -3],
        ],
        rhs: [12, -23],
      },
      bounds: [
        { lower: -3, upper: -2 },
        { lower: -3, upper: -2 },
        { lower: 1, upper: 5 },
      ],
    };
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "seed 169072");
  });
});

/** A box-only program. */
function spec(q: number[][], c: number[], lower: number[], upper: number[]): QuadraticProgramSpec {
  return {
    q,
    c,
    inequalities: { coefficients: [], rhs: [] },
    equalities: { coefficients: [], rhs: [] },
    bounds: lower.map((low, at) => ({ lower: low, upper: upper[at] ?? Infinity })),
  };
}

function checkOptimal(problem: QuadraticProgramSpec, point: number[], optimum: QuadraticOptimum, random: Random, seed = SEED): void {
  const scale = scaleOf(problem, [...optimum.x, ...point]);
  checkAgainstExact(problem, optimum.x, `seed ${seed}`, GENERATED_CHECKS);
  assert.ok(Math.abs(objective(problem, optimum.x) - optimum.fun) <= SLACK * scale * scale, `seed ${seed} objective is that of x`);
  Array.from({ length: SAMPLED_POINTS }).forEach(() => {
    const share = random();
    const between = optimum.x.map((value, at) => value + share * ((point[at] ?? 0) - value));
    assert.ok(optimum.fun <= objective(problem, between) + SLACK * scale * scale, `seed ${seed} a feasible point does better`);
  });
}

describe("QUADPROG steps to a row met within its share's rounding", () => {
  it("takes a step to a row met within its share's rounding where the step moves x past its rounding", () => {
    // The released y bound's step meets x + 2⁻⁴⁵·y ≤ 1 + 2⁻⁴⁶ at half its length, an exact move of 0.5 in y whose
    // share is within the row's rounding: held at once, the search stopped at (1, 0) short of (1, 0.5).
    const program: QuadraticProgramSpec = {
      ...spec(
        [
          [1, 0],
          [0, 1],
        ],
        [0, -1],
        [1, 0],
        [2, 2],
      ),
      inequalities: { coefficients: [[1, 2 ** -45]], rhs: [1 + 2 ** -46] },
    };
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "half step");
  });

  it("takes a step to a row whose share's rounding passes the doubles", () => {
    // normal·x + rhs passes the doubles, so the share's rounding is infinite while the share itself is finite.
    const program: QuadraticProgramSpec = {
      ...spec(
        [
          [0, 0],
          [0, 0],
        ],
        [0, -1],
        [1e308, 0],
        [Infinity, Infinity],
      ),
      inequalities: { coefficients: [[1, 1]], rhs: [1.5e308] },
    };
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "infinite rounding");
  });
});

// The rounding one move leaves in y can cover a later real move along y: only a row through the held vertex is met.
const TINY_SLOPE = 2 ** -45;

describe("QUADPROG steps on to a row that misses the vertex its held rows define", () => {
  it("takes a real move to a row whose share is within its rounding after an earlier move", () => {
    const program: QuadraticProgramSpec = {
      ...spec(
        [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        [0, -2, 0],
        [1, 0, 0],
        [3, 3, 3],
      ),
      inequalities: {
        coefficients: [
          [0, 0, -1],
          [1, TINY_SLOPE, -1],
          [1, TINY_SLOPE, 0],
        ],
        rhs: [-1, TINY_SLOPE / 2, 1 + TINY_SLOPE],
      },
    };
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "drifted y");
  });

  it("takes a move of a few ulps to a row just past the vertex", () => {
    const program: QuadraticProgramSpec = {
      ...spec(
        [
          [1, 0],
          [0, 1],
        ],
        [0, -2],
        [1, 0],
        [3, 3],
      ),
      inequalities: {
        coefficients: [
          [0, -1],
          [1, 2 ** -14],
        ],
        rhs: [-1, 1 + 2 ** -14 + 2 ** -47],
      },
    };
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "just past");
  });
});

// A y within the vertex's rounding still decides z through the last row, which scales it by 2¹⁴.
const amplified = (slack: number): QuadraticProgramSpec => {
  const bound = 1.25 + slack;
  return {
    ...spec(
      [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      [0, -1.125, -1],
      [1, 0, -1],
      [3, 3, 3],
    ),
    inequalities: {
      coefficients: [
        [-1, -0.25, 0],
        [1, 0.25, 0],
        [0, -1, 0],
        [0, 0, -1],
        [0, -1, 2 ** -14],
      ],
      rhs: [-bound, bound, -1, 0, -1],
    },
  };
};

// A step that crosses the vertex ends farther from it yet still leaves y where the last row cuts z.
const crossing = (): QuadraticProgramSpec => {
  const ulp = 2 ** -52;
  const tilt = 1 / 32;
  const reach = 1 + 16 * ulp;
  return {
    ...spec(
      [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ],
      [0, -1 - tilt / 2, -1, 0],
      [1, 0, -1, 1],
      [3, 3, 3, 3],
    ),
    inequalities: {
      coefficients: [
        [-1, -0.25, 0, 0],
        [1, tilt, 0, -0.5],
        [0, -1, 0, 0],
        [0, 0, -1, 0],
        [0, -1, 2 ** -14, 0],
      ],
      rhs: [-1.25 - 4 * ulp, 0.5 + tilt * reach, -1 - 11 * ulp, 0, 2 ** -14 - reach],
    },
  };
};

// The step moves w away from the vertex more than it moves y toward it, and the last row weighs y alone.
const mixedDirections = (): QuadraticProgramSpec => {
  const ulp = 2 ** -52;
  const tilt = 2 ** -14;
  return {
    ...spec(
      [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ],
      [0, -1.125, -1, -1.03125],
      [1, 0, -1, 0],
      [3, 3, 3, 3],
    ),
    inequalities: {
      coefficients: [
        [0, 1, 0, 1],
        [-1, -0.25, 0, 0],
        [1, 0.25, 0, 0],
        [0, -1, 0, 0],
        [0, -2, 0, -1],
        [0, 0, -1, 0],
        [0, -1, tilt, 0],
      ],
      rhs: [2 + 48 * ulp, -1.25 - ulp, 1.25 + ulp, -1, -3, 0, tilt - 1 - 4 * ulp],
    },
  };
};

// Seed 169072's program with z added: its last row weighs the second inequality's slack by 2¹⁰ against z alone.
const seedWithAmplifier = (): QuadraticProgramSpec => ({
  q: [
    [27, 0, 1, 24],
    [0, 1, 0, 0],
    [1, 0, 31, -18],
    [24, 0, -18, 35],
  ],
  c: [0, -64 - 2 ** -10, -2, 5],
  inequalities: {
    coefficients: [
      [4, 0, 0, 2],
      [-5, 0, 5, 2],
      [4, 0, 4, 5],
      [-5, 2 ** -10, 5, 2],
    ],
    rhs: [1, 6, 0, 6.0625],
  },
  equalities: {
    coefficients: [
      [-3, 0, 0, 2],
      [3, 0, 4, -3],
    ],
    rhs: [12, -23],
  },
  bounds: [
    { lower: -3, upper: -2 },
    { lower: 0, upper: 128 },
    { lower: -3, upper: -2 },
    { lower: 1, upper: 5 },
  ],
});

// x within rounding of the exact minimum's vertex, where the rounded multipliers there still release a row.
const releasingAtVertex = (): QuadraticProgramSpec => {
  const a = 2 ** -9;
  const h = 2 ** -20;
  return {
    q: [
      [1, 0, 0, -h],
      [0, 1, 0, h],
      [0, 0, 1, 0],
      [-h, h, 0, 4 * h * h],
    ],
    c: [5, 0, 0, h * a],
    equalities: {
      coefficients: [
        [-3, 0, 2, 0],
        [3, 4, -3, 0],
      ],
      rhs: [6 - 3 * a, -9 + 3 * a],
    },
    inequalities: { coefficients: [[-5, 5, 2, 0]], rhs: [6 - 5 * a] },
    bounds: [
      { lower: a - 1, upper: a },
      { lower: -1, upper: 0.5 },
      { lower: 1, upper: 5 },
      { lower: 0, upper: 1 },
    ],
  };
};

// Seed 169072's rows and boxes scaled by 2⁵¹², with a linear objective whose value at the vertex is just below the
// largest double: x within rounding of the vertex can overflow where the step's end does not.
const seedNearOverflow = (): QuadraticProgramSpec => {
  const scale = 2 ** 512;
  const weight = (1 - 2 ** -49) * 2 ** 504;
  return {
    q: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    c: [80 * weight, -208 * weight, 0],
    inequalities: {
      coefficients: [
        [4, 0, 2],
        [-5, 5, 2],
        [4, 4, 5],
      ],
      rhs: [scale, 6 * scale, 0],
    },
    equalities: {
      coefficients: [
        [-3, 0, 2],
        [3, 4, -3],
      ],
      rhs: [12 * scale, -23 * scale],
    },
    bounds: [
      { lower: -3 * scale, upper: -2 * scale },
      { lower: -3 * scale, upper: -2 * scale },
      { lower: scale, upper: 5 * scale },
    ],
  };
};

describe("QUADPROG steps on from a point short of the vertex its rows define", () => {
  it("takes a real move to a row through the vertex where x is a real move short of it", () => {
    // After the first tilted row is released, its opposite meets the vertex exactly while x is still 2⁻³³ below it.
    const slope = 2 ** -14;
    const bound = 1 + slope + 2 ** -47;
    const program: QuadraticProgramSpec = {
      ...spec(
        [
          [1, 0],
          [0, 1],
        ],
        [0, -1 - slope / 2],
        [1, 0],
        [3, 3],
      ),
      inequalities: {
        coefficients: [
          [-1, -slope],
          [1, slope],
          [0, -1],
        ],
        rhs: [-bound, bound, -1],
      },
    };
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "opposite rows");
  });

  [2 ** -48, 2 ** -49].forEach((slack) => {
    it(`takes a move of a few ulps toward the vertex that a later row amplifies (slack ${slack})`, () => {
      const program = amplified(slack);
      const answer = solveQuadraticProgram(program, AS_QUADPROG);
      assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
      checkAgainstExact(program, answer.x, "amplified");
    });
  });

  it("takes a step that crosses the vertex its rows define", () => {
    const program = crossing();
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "crossing");
  });

  it("takes a step that moves one coordinate toward the vertex while the whole moves away", () => {
    const program = mixedDirections();
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "mixed directions");
  });

  it("takes a step to a row whose slack a later row amplifies where the vertex is not the minimum", () => {
    const program = seedWithAmplifier();
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "seed with amplifier");
  });
});

describe("QUADPROG skips a step of rounding only where x is then its answer", () => {
  it("takes the step where the vertex is the exact minimum but a row would leave at x", () => {
    // Joined with no move, the rounded multipliers at x released another bound and the search cycled to #NUM!.
    const program = releasingAtVertex();
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "releasing at the vertex");
  });

  it("takes the step where the objective at x would overflow", () => {
    const program = seedNearOverflow();
    const answer = solveQuadraticProgram(program, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(answer), JSON.stringify(answer));
    checkAgainstExact(program, answer.x, "near overflow");
  });
});

describe(`QUADPROG over generated programs (seed ${SEED})`, () => {
  it("passes the generated check at QUADPROG_SEED=925807's vertex, which five rows fix through an ill-conditioned system", () => {
    const optimum = solveQuadraticProgram(roundedVertex, AS_QUADPROG);
    assert.ok(!isSpreadsheetErrorValue(optimum), JSON.stringify(optimum));
    checkOptimal(roundedVertex, roundedVertexPoint, optimum, seededRandom(ROUNDED_VERTEX_SEED), ROUNDED_VERTEX_SEED);
  });

  it("stays feasible, reaches the exact optimal value, and beats feasible points", () =>
    forTrials(SEED, TRIALS, (random) => {
      const { problem, point } = generatedProblem(random);
      const optimum = solveQuadraticProgram(problem, AS_QUADPROG);
      assert.ok(!isSpreadsheetErrorValue(optimum), `seed ${SEED} solved: ${isSpreadsheetErrorValue(optimum) ? optimum.code : "ok"} ${JSON.stringify(problem)}`);
      checkOptimal(problem, point, optimum, random);
    }));

  it("answers a box-only program with Q = BᵀB as LSQ.LINEAR answers ½‖B·x − t‖²", () =>
    forTrials(SEED, TRIALS, (random) => {
      const n = 1 + Math.floor(random() * 5);
      const b = drawn(random, n + Math.floor(random() * 3), n);
      const t = b.map(() => small(random));
      const lower = Array.from({ length: n }, () => (random() < 0.3 ? -Infinity : small(random)));
      const upper = lower.map((low) => (random() < 0.3 ? Infinity : Math.max(low, 0) + 1 + Math.floor(random() * 3)));
      const q = transposed(b, n).map((row) => transposed(b, n).map((other) => dot(row, other)));
      const c = transposed(b, n).map((column) => -dot(column, t));
      const optimum = solveQuadraticProgram(spec(q, c, lower, upper));
      const fit = boundedLeastSquares(b, t, lower, upper);
      assert.ok(!isSpreadsheetErrorValue(optimum) && !isSpreadsheetErrorValue(fit), `seed ${SEED} solved`);
      const expected = (fit.residualNorm ** 2 - dot(t, t)) / 2;
      assert.ok(Math.abs(optimum.fun - expected) <= SLACK * scaleOf(spec(q, c, lower, upper), fit.x) ** 2, `seed ${SEED} ${optimum.fun} vs ${expected}`);
    }));
});
