import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { onEdge, predictorRounding, type EdgeRow } from "../../src/engine/functions/glm-edge-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

// x's units, from small to large; each fit should only rescale its slope and standard error by 1/s.
const SCALES = [1e-12, 1e-3, 1, 1e3, 1e12];
const UNIT_SCALE = 1;
// Each scaled fit is a few roundings and IRLS's settling from the unit one.
const RELATIVE_TOLERANCE = 1e-9;
const STRATA_OUTCOMES = [0, 0, 1, 1, 1, 0];
const COUNTS = [1, 2, 1, 3, 4, 5];
const COEFFICIENT_COLUMN = 1;
const ERROR_COLUMN = 2;
const SLOPE_ROW_WITH_CONSTANT = 2;
const SLOPE_ROW_ALONE = 1;

/** The #511 strata: x = −s in the first three rows, +s in the last three. */
const strata = (scale: number): number[][] => STRATA_OUTCOMES.map((y, row) => [y, row < STRATA_OUTCOMES.length / 2 ? -scale : scale]);
const countLine = (scale: number): number[][] => COUNTS.map((y, row) => [y, (row + 1) * scale]);

const numberAt = (table: CellValue[][], row: number, column: number): number => {
  const value = table[row]?.[column];
  assert.equal(typeof value, "number", JSON.stringify(table[0]));
  return Number(value);
};
const isNear = (value: number, reference: number): boolean => Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference);

/** The slope and its standard error, each times the scale. */
function scaledSlope(formula: string, rowsAt: (scale: number) => number[][], slopeRow: number, scale: number): [number, number] {
  const table = spilledBeside(formula, rowsAt(scale));
  return [numberAt(table, slopeRow, COEFFICIENT_COLUMN) * scale, numberAt(table, slopeRow, ERROR_COLUMN) * scale];
}

function expectUnitFree(formula: string, rowsAt: (scale: number) => number[][], slopeRow: number): void {
  const [unitSlope, unitError] = scaledSlope(formula, rowsAt, slopeRow, UNIT_SCALE);
  SCALES.forEach((scale) => {
    const [slope, error] = scaledSlope(formula, rowsAt, slopeRow, scale);
    assert.ok(isNear(slope, unitSlope) && isNear(error, unitError), `${formula} at ${scale}: ${slope}, ${error} against ${unitSlope}, ${unitError}`);
  });
}

describe("GLM's fit in any units of x", () => {
  it("answers the binomial strata's slope ln 2 / s at every scale", () => {
    SCALES.forEach((scale) => {
      const [slope] = scaledSlope('=GLM(A1:A6,B1:B6,"binomial")', strata, SLOPE_ROW_WITH_CONSTANT, scale);
      assert.ok(isNear(slope, Math.LN2), `at ${scale}: ${slope}`);
    });
    expectUnitFree('=GLM(A1:A6,B1:B6,"binomial")', strata, SLOPE_ROW_WITH_CONSTANT);
  });

  it("rescales every other family's slope and standard error only by the units", () => {
    expectUnitFree('=GLM(A1:A6,B1:B6,"poisson")', strata, SLOPE_ROW_WITH_CONSTANT);
    ["gaussian", "gamma", "negativebinomial"].forEach((family) => expectUnitFree(`=GLM(A1:A6,B1:B6,"${family}","log",FALSE)`, countLine, SLOPE_ROW_ALONE));
  });

  it("is #NUM! for a maximum with a mean on the family's edge, whatever the units", () => {
    const line = (scale: number): number[][] => [0, 1, 2, 3, 4, 5].map((y) => [y, y * scale]);
    SCALES.forEach((scale) =>
      ["poisson", "negativebinomial"].forEach((family) =>
        assert.equal(spilledBeside(`=GLM(A1:A6,B1:B6,"${family}","identity")`, line(scale))[0]?.[0], "#NUM!", `${family} at ${scale}`),
      ),
    );
  });
});

const positiveRow = (mean: number, coefficients: readonly number[]): EdgeRow => ({
  entries: [1, 0],
  coefficients,
  mean,
  edgeDistance: (value) => value,
  linkSlope: () => 1,
});

describe("onEdge", () => {
  it("reads a mean within the predictor's rounding of the edge as on it, and one past it as off", () => {
    const coefficients = [0, 1];
    const reach = predictorRounding([1, 0], coefficients);
    assert.ok(reach > 0);
    [0, reach / 2, reach, -reach].forEach((mean) => assert.equal(onEdge(positiveRow(mean, coefficients)), true, `${mean}`));
    [reach * 4, 0.5, 1].forEach((mean) => assert.equal(onEdge(positiveRow(mean, coefficients)), false, `${mean}`));
  });

  it("carries the rounding through the link's slope, and reads a family without an edge as never on it", () => {
    const steep = { ...positiveRow(1e-300, [1, 1]), linkSlope: (mean: number) => 1 / mean };
    assert.equal(onEdge(steep), false);
    const gaussian = { ...positiveRow(0, [1, 1]), edgeDistance: () => Number.POSITIVE_INFINITY };
    assert.equal(onEdge(gaussian), false);
  });

  it("reads a distance it cannot tell as on the edge", () => {
    assert.equal(onEdge({ ...positiveRow(0.5, [1, 1]), edgeDistance: () => Number.NaN }), true);
  });

  it("takes the binomial's upper edge as the lower one", () => {
    const binomial = (mean: number): EdgeRow => ({ ...positiveRow(mean, [0, 1]), edgeDistance: (value) => Math.min(value, 1 - value) });
    assert.equal(onEdge(binomial(1)), true);
    assert.equal(onEdge(binomial(1 - 1e-3)), false);
  });
});
