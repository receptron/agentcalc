// QUADPROG's last check: x must meet every stated row within the rounding of that row's own terms.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { meetsEveryRowAtScale } from "../../src/engine/functions/quadratic-row-miss-math.ts";
import { spilled } from "./quadraticProgramChecks.ts";
import { generatedProblem } from "./quadraticProgramGenerator.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { solveQuadraticProgram, solveQuadraticProgramWithMultipliers, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const SEED = Number(process.env["QUADPROG_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const FREE = { lower: -Infinity, upper: Infinity };

/** Two equalities, the second the first with its last coefficient moved by a relative 1E-6 … 1E-15, free variables. */
function nearlyDependent(random: Random): QuadraticProgramSpec {
  const n = 2 + Math.floor(random() * 3);
  const first = Array.from({ length: n }, () => Math.floor(random() * 7) - 3 || 1);
  const shift = 10 ** -(6 + Math.floor(random() * 10));
  const second = first.map((value, k) => (k === n - 1 ? value * (1 + shift) + shift : value));
  return {
    q: first.map((_, i) => first.map((__, j) => (i === j ? 1 : 0))),
    c: first.map(() => Math.floor(random() * 5) - 2),
    inequalities: { coefficients: [], rhs: [] },
    equalities: { coefficients: [first, second], rhs: [Math.floor(random() * 5) - 2, Math.floor(random() * 5) - 2] },
    bounds: first.map(() => FREE),
  };
}

const statedRows = (spec: QuadraticProgramSpec): { normal: number[]; rhs: number; equality: boolean }[] => [
  ...spec.equalities.coefficients.map((normal, at) => ({ normal, rhs: spec.equalities.rhs[at] ?? 0, equality: true })),
  ...spec.inequalities.coefficients.map((normal, at) => ({ normal, rhs: spec.inequalities.rhs[at] ?? 0, equality: false })),
];

const row = (normal: number[], rhs: number, equality: boolean): { normal: number[]; rhs: number; equality: boolean } => ({ normal, rhs, equality });

describe("meetsEveryRowAtScale", () => {
  it("accepts a point on its rows, inside an inequality, and a miss within the rounding of the row's terms", () => {
    assert.equal(meetsEveryRowAtScale([row([1, 1], 1, true), row([1, -1], 5, false)], [0.25, 0.75]), true);
    assert.equal(meetsEveryRowAtScale([row([1e10, 1], 1e10, true)], [1 + 1e-12, 0]), true);
    assert.equal(meetsEveryRowAtScale([row([1e-300, 1e-300], 1e-300, true)], [0.5, 0.5]), true);
  });

  it("accepts no rows and a row of zeros it meets", () => {
    assert.equal(meetsEveryRowAtScale([], [1, 2]), true);
    assert.equal(meetsEveryRowAtScale([row([0, 0], 0, true)], [3, 4]), true);
  });

  it("rejects a miss past the rounding of the row's own terms, either side of an equality, the wrong side of an inequality", () => {
    assert.equal(meetsEveryRowAtScale([row([1, 1], 1, true)], [0.50390625, 0.50390625]), false);
    assert.equal(meetsEveryRowAtScale([row([1, 1], 1, true)], [0.49, 0.5]), false);
    assert.equal(meetsEveryRowAtScale([row([1, 0], 1, false)], [1 + 1e-6, 0]), false);
    assert.equal(meetsEveryRowAtScale([row([1, 0], 1, false)], [-1e6, 0]), true);
  });

  it("checks every row, not only the first", () => {
    assert.equal(meetsEveryRowAtScale([row([1, 1], 1, true), row([1, -1], 1, true)], [0.5, 0.5]), false);
  });

  it("draws the line at 1E-10 of the row's terms", () => {
    assert.equal(meetsEveryRowAtScale([row([1, 1], 1, true)], [1, 2.5e-10]), true);
    assert.equal(meetsEveryRowAtScale([row([1, 1], 1, true)], [1, 3.5e-10]), false);
    assert.equal(meetsEveryRowAtScale([row([1, 0], 0, true)], [9e-11, 1]), true);
    assert.equal(meetsEveryRowAtScale([row([1, 0], 0, true)], [1.1e-10, 1]), false);
  });

  it("sums a wide row's coefficient sizes without losing their low bits", () => {
    // 128 coefficients just off 2^-8 sum to 1.5 ± 2^-46 only when summed exactly; the miss sits between the two cutoffs.
    const wide = (sign: number): boolean =>
      meetsEveryRowAtScale(
        [row([1, ...Array<number>(128).fill(2 ** -8 + sign * 2 ** -53), 0], 0, true)],
        [1.5e-10 + sign * 24 * 2 ** -85, ...Array<number>(128).fill(0), 1],
      );
    assert.equal(wide(1), true);
    assert.equal(wide(-1), false);
  });

  it("rejects a miss its right side's size could hide below the smallest normal double", () => {
    assert.equal(meetsEveryRowAtScale([row([1], 1, true)], [1.0000000002]), false);
    assert.equal(meetsEveryRowAtScale([row([1], 2 ** 1023, true)], [1.0000000002 * 2 ** 1023]), false);
  });

  it("decides a row the same at every power-of-two scale, at the ends of the doubles too", () => {
    [1e308, 1, 5e-324].forEach((size) => {
      assert.equal(meetsEveryRowAtScale([row([size, size], 0, true)], [0, 0]), true, String(size));
      assert.equal(meetsEveryRowAtScale([row([size, size], 0, true)], [0.25, 0]), false, String(size));
    });
    assert.equal(meetsEveryRowAtScale([row([1, 0], 1, true)], [1e-320, 0]), false);
    assert.equal(meetsEveryRowAtScale([row([1e308], 1e-20, true)], [0]), false);
    assert.equal(meetsEveryRowAtScale([row([1e308], -1e-20, false)], [0]), false);
    assert.equal(meetsEveryRowAtScale([row([1e308], 1e-20, false)], [0]), true);
    assert.equal(meetsEveryRowAtScale([row([1, 0], 1, false)], [1e-320, 0]), true);
    assert.equal(meetsEveryRowAtScale([row([1, 0], -1, false)], [1e-320, 0]), false);
    assert.equal(meetsEveryRowAtScale([row([1, 1], 0, true)], [1.5e308, -1e308]), false);
    assert.equal(meetsEveryRowAtScale([row([1, 1], 0, true)], [1.5e308, -1.5e308]), true);
  });

  it("rejects a row of zeros it cannot meet, and NaN", () => {
    assert.equal(meetsEveryRowAtScale([row([0, 0], 1, true)], [3, 4]), false);
    assert.equal(meetsEveryRowAtScale([row([1, 1], 1, true)], [Number.NaN, 0]), false);
  });
});

describe("QUADPROG answers no point that misses a stated row", () => {
  it("is #NUM! for nearly dependent equalities with free variables, where the search's drift left x off both rows", () => {
    assert.deepEqual(spilled('=QUADPROG({1,0;0,1},{0,0},,,{1,1;1,1.00000000000004},{1;2},{"-inf","inf"})'), ["#NUM!"]);
  });

  it("still answers the point the rows meet where they are less nearly dependent, and #N/A boxed", () => {
    const [x = Number.NaN, y = Number.NaN] = spilled('=QUADPROG({1,0;0,1},{0,0},,,{1,1;1,1.000000000004},{1;2},{"-inf","inf"})').map(Number);
    assert.ok(Math.abs(x + y - 1) <= 1e-10 * (Math.abs(x) + Math.abs(y) + 1), String([x, y]));
    assert.ok(Math.abs(x + 1.000000000004 * y - 2) <= 1e-10 * (Math.abs(x) + Math.abs(y) + 2), String([x, y]));
    assert.deepEqual(spilled("=QUADPROG({1,0;0,1},{0,0},,,{1,1;1,1.00000000000004},{1;2})"), ["#N/A"]);
  });

  it("checks inequalities too, where only the multiplier search, which skips the check, answers the point", () => {
    const spec: QuadraticProgramSpec = {
      q: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      c: [0, 0, -1e8],
      inequalities: { coefficients: [[-1, -1.00000000000004, 0]], rhs: [-2] },
      equalities: { coefficients: [[1, 1, 0]], rhs: [1] },
      bounds: [FREE, FREE, FREE],
    };
    assert.deepEqual(spilled('=QUADPROG({1,0,0;0,1,0;0,0,1},{0,0,-1E8},{-1,-1.00000000000004,0},-2,{1,1,0},1,{"-inf","inf"})'), ["#NUM!"]);
    assert.ok(isSpreadsheetErrorValue(solveQuadraticProgram(spec)));
    const searched = solveQuadraticProgramWithMultipliers(spec);
    assert.ok(!isSpreadsheetErrorValue(searched) && searched.x[2] === 1e8, JSON.stringify(searched));
  });
});

describe("QUADPROG at the ends of the doubles", () => {
  it("answers the exact optimum at 0 of a row whose coefficients' sizes overflow when summed", () => {
    assert.deepEqual(spilled('=QUADPROG({1,0;0,1},{0,0},,,{1E308,1E308},0,{"-inf","inf"})'), [0, 0, 0]);
  });

  it("forms a row's miss rounded once, so a point within the allowance by a few units is answered", () => {
    const formula = '=QUADPROG({1,0,0;0,1,0;0,0,1},{0,0,-47.75374488470413},,,{1,1,0;1,1.00000000000001,0},{1;1.00000001},{"-inf","inf"})';
    assert.ok(
      spilled(formula).every((value) => typeof value === "number"),
      formula,
    );
  });
});

describe(`QUADPROG's answers meet every stated row at x's scale (seed ${SEED}; rerun with QUADPROG_SEED=<seed>)`, () => {
  it("holds over generated programs and nearly dependent equalities", () => {
    forTrials(SEED, TRIALS, (random) => {
      [generatedProblem(random).problem, nearlyDependent(random)].forEach((spec) => {
        const found = solveQuadraticProgram(spec, { certifyRoundingRelease: true });
        if (!isSpreadsheetErrorValue(found)) assert.ok(meetsEveryRowAtScale(statedRows(spec), found.x), JSON.stringify({ spec, x: found.x }));
      });
    });
  });
});
