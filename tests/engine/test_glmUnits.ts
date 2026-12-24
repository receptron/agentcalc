import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { scoreShares, stationary, STATIONARY_SHARE, type ScoreInput } from "../../src/engine/functions/glm-edge-math.ts";
import { DEFAULT_ALPHA, FAMILY_NAMES, familyOf, type FamilyName } from "../../src/engine/functions/glm-families.ts";
import { LINKS, type LinkName } from "../../src/engine/functions/glm-links.ts";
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
const BINOMIAL_TRIALS = 4;
// The second group's mean, (3e15 + 5e15) / 2, fitted by its own column.
const GROUP_MEAN = 4e15;
// A mean IRLS leaves just off the edge it is drawn to.
const EDGE_MEAN = 1e-12;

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

/** The rows y, x·s (and the binomial's trials), as one table. */
const scaledRows = (ys: readonly number[], scale: number, trials?: number): number[][] =>
  ys.map((y, row) => (trials === undefined ? [y, row * scale] : [y / trials, row * scale, trials]));
const firstCellOf = (formula: string, rows: number[][]): CellValue | undefined => spilledBeside(formula, rows)[0]?.[0];

describe("GLM's maximum on the edge of the family's range", () => {
  it("is #NUM! at every scale where the maximum leaves a mean on the edge", () => {
    SCALES.forEach((scale) => {
      assert.equal(firstCellOf('=GLM(A1:A6,B1:B6,"poisson","identity")', scaledRows([2, 5, 0, 4, 1, 0], scale)), "#NUM!", `Poisson at ${scale}`);
      const binomial = scaledRows([0, 1, 4, 1, 3, 4], scale, BINOMIAL_TRIALS);
      assert.equal(firstCellOf('=GLM(A1:A6,B1:B6,"binomial","identity",,,,C1:C6)', binomial), "#NUM!", `binomial at ${scale}`);
      assert.equal(firstCellOf('=GLM(A1:A4,B1:B4,"poisson","identity")', scaledRows([0, 2, 1, 3], scale)), "#NUM!", `zero intercept at ${scale}`);
    });
  });

  it("still fits a nearby maximum inside the range, at every scale", () => {
    expectUnitFree('=GLM(A1:A6,B1:B6,"poisson","identity")', (scale) => scaledRows([2, 5, 1, 4, 1, 1], scale), SLOPE_ROW_WITH_CONSTANT);
  });

  it("fits groups a row's absent coefficient does not reach, whatever the other column's units", () => {
    [1, 2].forEach((scale) => {
      const rows = [
        [1, 1, 0],
        [1, 1, 0],
        [3e15, 0, scale],
        [5e15, 0, scale],
      ];
      const table = spilledBeside('=GLM(A1:A4,B1:C4,"poisson","identity",FALSE)', rows);
      assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, COEFFICIENT_COLUMN), 1), `at ${scale}: ${JSON.stringify(table[1])}`);
      assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE + 1, COEFFICIENT_COLUMN) * scale, GROUP_MEAN), `at ${scale}: ${JSON.stringify(table[2])}`);
    });
  });
});

/** The score input of a fit of `ys` on a constant and x = 0, 1, …, with the family's and link's own parts. */
function scoreInput(familyName: FamilyName, linkName: LinkName, ys: readonly number[], means: readonly number[]): ScoreInput {
  const family = familyOf(familyName, DEFAULT_ALPHA);
  const link = LINKS[linkName];
  return {
    ys,
    means,
    weights: ys.map(() => 1),
    columns: [ys.map(() => 1), ys.map((_, row) => row)],
    scoreFactor: (mean, weight) => weight / (family.variance(mean) * link.slope(mean)),
    edgeDistance: family.edgeDistance ?? Math.abs,
  };
}

describe("stationary", () => {
  it("holds at an interior maximum and fails at one on the edge, through each family's own parts", () => {
    assert.equal(stationary(scoreInput("poisson", "identity", [1, 2, 3], [1, 2, 3])), true);
    assert.equal(stationary(scoreInput("poisson", "identity", [0, 1, 2], [EDGE_MEAN, 1, 2])), false);
    assert.equal(stationary(scoreInput("binomial", "identity", [0.5, 0.75, 1], [0.5, 0.75, 1 - EDGE_MEAN])), false);
    assert.equal(stationary(scoreInput("gamma", "identity", [1, 2, 3], [1, 2, 3])), true);
  });

  it("reads each coefficient's score against its own scale, which a perfect fit does not make 0", () => {
    const shares = scoreShares(scoreInput("poisson", "identity", [1, 2, 3], [1 + Number.EPSILON, 2, 3]));
    assert.ok(
      shares.every((share) => share < STATIONARY_SHARE),
      JSON.stringify(shares),
    );
  });

  it("is not stationary where a sum is not finite", () => {
    assert.equal(stationary(scoreInput("poisson", "identity", [0, 1, 2], [0, 1, 2])), false);
  });
});

describe("each family's range", () => {
  it("has an edge for every family but the Gaussian, the binomial's at 1 as well as 0", () => {
    const binomial = familyOf("binomial", DEFAULT_ALPHA).edgeDistance;
    // 1 − EDGE_MEAN holds EDGE_MEAN only to the rounding of a double near 1.
    assert.ok(Math.abs((binomial?.(1 - EDGE_MEAN) ?? 0) - EDGE_MEAN) <= Number.EPSILON);
    assert.equal(familyOf("gamma", DEFAULT_ALPHA).edgeDistance?.(EDGE_MEAN), EDGE_MEAN);
    FAMILY_NAMES.forEach((name) => assert.equal(familyOf(name, DEFAULT_ALPHA).edgeDistance !== undefined, name !== "gaussian", name));
  });
});
