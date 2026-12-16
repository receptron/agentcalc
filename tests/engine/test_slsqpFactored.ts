// The SLSQP subproblem in its curvature's factored coordinates (slsqp-factored-math.ts): the program over y = Lᵀ·x
// has the identity for curvature and the same optimum, mapped back; the box becomes rows; a Q with no factor is an error.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { factoredProgram, unfactored } from "../../src/engine/functions/slsqp-factored-math.ts";
import { solveQuadraticProgram, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const NO_ROWS = { coefficients: [], rhs: [] };
const FREE = { lower: -Infinity, upper: Infinity };
// Answers through the factor and straight from QUADPROG agree to this share of max(1, |x|): rounding only.
const AGREEMENT = 1e-12;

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

/** x from QUADPROG on the factored program, mapped back. */
function solvedThroughFactor(program: QuadraticProgramSpec): number[] {
  const factored = factoredProgram(program);
  assert.ok(!isSpreadsheetErrorValue(factored));
  const solved = solveQuadraticProgram(factored.program);
  assert.ok(!isSpreadsheetErrorValue(solved), JSON.stringify(factored.program));
  return unfactored(factored.lower, solved.x);
}

function assertSameOptimum(program: QuadraticProgramSpec): void {
  const direct = solveQuadraticProgram(program);
  assert.ok(!isSpreadsheetErrorValue(direct));
  const through = solvedThroughFactor(program);
  direct.x.forEach((value, at) => assert.ok(Math.abs((through[at] ?? Number.NaN) - value) <= AGREEMENT * Math.max(1, Math.abs(value)), String(through)));
}

describe("the subproblem in factored coordinates", () => {
  it("has the identity for curvature, free coordinates, and the gradient through L⁻¹", () => {
    const factored = factoredProgram(spec({ q: [[4]], c: [-2], bounds: [FREE] }));
    assert.ok(!isSpreadsheetErrorValue(factored));
    assert.deepEqual(factored.program.q, [[1]]);
    assert.deepEqual(factored.program.c, [-1]);
    assert.deepEqual(factored.program.bounds, [FREE]);
    assert.deepEqual(unfactored(factored.lower, [-1]), [-0.5]);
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
    const factored = factoredProgram(
      spec({
        bounds: [
          { lower: 0.3, upper: 0.3 },
          { lower: -1, upper: Infinity },
        ],
      }),
    );
    assert.ok(!isSpreadsheetErrorValue(factored));
    assert.equal(factored.program.inequalities.rhs.length, 1);
    assert.deepEqual(factored.program.inequalities.rhs, [1]);
    assert.deepEqual(factored.program.equalities.rhs, [0.3]);
    const x = solvedThroughFactor(
      spec({
        bounds: [
          { lower: 0.3, upper: 0.3 },
          { lower: -1, upper: Infinity },
        ],
      }),
    );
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
    assert.ok(Math.abs((x[0] ?? Number.NaN) - 1) <= 1e-3 && Math.abs((x[1] ?? Number.NaN) + 1) <= 1e-3, String(x));
  });

  it("answers #NUM! for a curvature that is not positive definite and #VALUE! for one that is not symmetric", () => {
    assert.equal(
      factoredProgram(
        spec({
          q: [
            [1, 0],
            [0, -1],
          ],
        }),
      ),
      NUM_ERROR,
    );
    assert.equal(
      factoredProgram(
        spec({
          q: [
            [1, 1],
            [1, 1],
          ],
        }),
      ),
      NUM_ERROR,
    );
    assert.equal(
      factoredProgram(
        spec({
          q: [
            [1, 0.5],
            [0, 1],
          ],
        }),
      ),
      VALUE_ERROR,
    );
  });

  it("factors an empty program to an empty one", () => {
    const factored = factoredProgram({ q: [], c: [], inequalities: NO_ROWS, equalities: NO_ROWS, bounds: [] });
    assert.ok(!isSpreadsheetErrorValue(factored));
    assert.deepEqual(factored.program.q, []);
    assert.deepEqual(unfactored(factored.lower, []), []);
  });
});
