// The SLSQP subproblem in its curvature's Cholesky coordinates (slsqp-factored-math.ts): the program over y = Cᵀ·x
// has the identity for curvature and the same optimum, mapped back; the box becomes rows.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { factoredProgram, unfactored, type UncurvedProgram } from "../../src/engine/functions/slsqp-factored-math.ts";
import { choleskyLower, ldlFactored } from "../../src/engine/functions/ldl-factor-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { solveQuadraticProgram, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const NO_ROWS = { coefficients: [], rhs: [] };
const FREE = { lower: -Infinity, upper: Infinity };
// Answers through the factor and straight from QUADPROG agree to this share of max(1, |x|): rounding only.
const AGREEMENT = 1e-12;
const VALLEY_TOLERANCE = 1e-3;

const spec = (overrides: Partial<QuadraticProgramSpec>): QuadraticProgramSpec => ({
  q: [
    [4, 1],
    [1, 3],
  ],
  c: [-1, -2],
  inequalities: NO_ROWS,
  equalities: NO_ROWS,
  bounds: [FREE, FREE],
  ...overrides,
});

/** C with C·Cᵀ = q, through q's LDLᵀ factors. */
function choleskyOf(q: Matrix): Matrix {
  const factor = ldlFactored(q);
  assert.ok(!isSpreadsheetErrorValue(factor));
  const lower = choleskyLower(factor);
  assert.ok(!isSpreadsheetErrorValue(lower));
  return lower;
}

const uncurved = (program: QuadraticProgramSpec): UncurvedProgram => ({
  c: program.c,
  inequalities: program.inequalities,
  equalities: program.equalities,
  bounds: program.bounds,
});

/** x from QUADPROG on the factored program, mapped back. */
function solvedThroughFactor(program: QuadraticProgramSpec): number[] {
  const lower = choleskyOf(program.q);
  const factored = factoredProgram(uncurved(program), lower);
  const solved = solveQuadraticProgram(factored);
  assert.ok(!isSpreadsheetErrorValue(solved), JSON.stringify(factored));
  return unfactored(lower, solved.x);
}

function assertSameOptimum(program: QuadraticProgramSpec): void {
  const direct = solveQuadraticProgram(program);
  assert.ok(!isSpreadsheetErrorValue(direct));
  const through = solvedThroughFactor(program);
  direct.x.forEach((value, at) => assert.ok(Math.abs((through[at] ?? Number.NaN) - value) <= AGREEMENT * Math.max(1, Math.abs(value)), String(through)));
}

const PINNED = [
  { lower: 0.3, upper: 0.3 },
  { lower: -1, upper: Infinity },
];

describe("the subproblem in factored coordinates", () => {
  it("has the identity for curvature, free coordinates, and the gradient through C⁻¹", () => {
    const lower = choleskyOf([[4]]);
    const factored = factoredProgram(uncurved(spec({ q: [[4]], c: [-2], bounds: [FREE] })), lower);
    assert.deepEqual(factored.q, [[1]]);
    assert.deepEqual(factored.c, [-1]);
    assert.deepEqual(factored.bounds, [FREE]);
    assert.deepEqual(unfactored(lower, [-1]), [-0.5]);
  });

  it("has QUADPROG's optimum, free, under rows, and in a box", () => {
    assertSameOptimum(spec({}));
    assertSameOptimum(spec({ inequalities: { coefficients: [[1, 1]], rhs: [0.1] } }));
    assertSameOptimum(spec({ equalities: { coefficients: [[1, -1]], rhs: [0.2] } }));
    assertSameOptimum(
      spec({
        bounds: [
          { lower: -1, upper: 0.05 },
          { lower: 0.7, upper: Infinity },
        ],
      }),
    );
  });

  it("writes each finite box side as a row and a pinned coordinate as one equality", () => {
    const factored = factoredProgram(uncurved(spec({ bounds: PINNED })), choleskyOf(spec({}).q));
    assert.equal(factored.inequalities.rhs.length, 1);
    assert.deepEqual(factored.inequalities.rhs, [1]);
    assert.deepEqual(factored.equalities.rhs, [0.3]);
    const x = solvedThroughFactor(spec({ bounds: PINNED }));
    assert.ok(Math.abs((x[0] ?? Number.NaN) - 0.3) <= AGREEMENT, String(x));
  });

  it("solves a curvature steep along one direction and shallow across it, which QUADPROG alone reads as flat", () => {
    const valley = spec({
      q: [
        [2e12 + 2, 2e12],
        [2e12, 2e12],
      ],
      c: [-2, 0],
    });
    assert.ok(isSpreadsheetErrorValue(solveQuadraticProgram(valley)));
    const x = solvedThroughFactor(valley);
    assert.ok(Math.abs((x[0] ?? Number.NaN) - 1) <= VALLEY_TOLERANCE && Math.abs((x[1] ?? Number.NaN) + 1) <= VALLEY_TOLERANCE, String(x));
  });

  it("factors an empty program to an empty one", () => {
    const factored = factoredProgram({ c: [], inequalities: NO_ROWS, equalities: NO_ROWS, bounds: [] }, []);
    assert.deepEqual(factored.q, []);
    assert.deepEqual(unfactored([], []), []);
  });
});
