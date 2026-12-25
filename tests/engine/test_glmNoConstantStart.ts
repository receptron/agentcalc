// GLM's start without a constant column: the columns' least-squares fit to the constant predictor, taken for
// concave fits only and only where every point on its path is clearly inside the range.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import type { CellValue } from "../../src/engine/types.ts";

const COEFFICIENT_COLUMN = 1;
const EDGE_SCALES = [1e-12, 1e-3, 1, 1e3, 1e12, 3, 7, -2];
// Each scaled fit is a few roundings and IRLS's settling from the unit one.
const RELATIVE_TOLERANCE = 1e-9;
// A binomial identity fit without a constant whose first step puts a mean exactly on 0: its maximum is (1/(8s), 1/4).
const NO_CONSTANT_OUTCOMES = [1, 0, 1, 0];
const NO_CONSTANT_X = [1, 0, 0, 3];
const NO_CONSTANT_OTHER = [0, 1, 1, 1];
// Codex's no-constant identity fits from a projected start, as (x scaled by s, z) rows, and (s·slope, z coefficient).
// 1 + 16/7 is a unit where the first halving's midpoint rounds onto the edge.
const PROJECTED_START_SCALES = [1, 3, 11, 1 + 16 / 7];
const PROJECTED_START_TOLERANCE = 1e-12;
const PROJECTED_START_CASES = [
  {
    formula: '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)',
    rows: (s: number) => [
      [1, s, 5],
      [0, 0, 1],
      [1, 0, 1],
      [0, 4.5 * s, 23.5],
    ],
    expected: [-7 / 6, 1 / 4],
  },
  {
    formula: '=GLM(A1:A4,B1:C4,"poisson","identity",FALSE)',
    rows: (s: number) => [
      [1, s, 0],
      [0, 0, 1],
      [1, 0, 1],
      [0, 3 * s, 1],
    ],
    expected: [1 / 4, 1 / 3],
  },
  {
    formula: '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE,,,D1:D4)',
    rows: (s: number) => [
      [2, s, 0, 2],
      [1, 0, 1, 1],
      [1, 0, 1, 1],
      [0, 3 * s, 2, 2],
    ],
    expected: [1 / 9, 1 / 6],
  },
];
// Codex's other column, whose projected first mean sits within rounding of the margin before the columns are normalized.
const NEAR_MARGIN_OTHER = [0, 1, 1, 1.9999997615814593];
const PROPORTIONAL_SCALES = [1, 3];
// The projected start's slope is 0 in real arithmetic, so the first row's mean is on the range's edge.
const ON_EDGE_OTHER = [0, 1, 1, 2];
// Units where main's own start answers #NUM! too; at some others it fits, unit-dependently (#681).
const ON_EDGE_SCALES = [1, 2, 3, 4, 7, 21, 0.5, -1, -2];
// Codex's fits where IRLS from a projected start settles on a local optimum below the best.
const NOT_CONCAVE_FITS = [
  {
    formula: '=GLM(A2:A6,B2:C6,"negativebinomial","identity",FALSE,TRUE,,10)',
    rows: [
      ["y", "x", "z"],
      [0, 1, 0],
      [1, -1, 3],
      [20, 2, 2],
      [1, -1, 1],
      [10, 1, 1],
    ],
  },
  {
    formula: '=GLM(A1:A5,B1:C5,"gamma","identity",FALSE)',
    rows: [
      [1, 10, 5],
      [1, -1, 1],
      [1, -1, 2],
      [100, 10, 3],
      [500, 0, 1],
    ],
  },
  {
    formula: '=GLM(A1:A4,B1:C4,"gaussian","inverse",FALSE)',
    rows: [
      [0, -2, 1],
      [0, -2, -3],
      [2, 1, -1],
      [6, 0, -3],
    ],
  },
];
const NO_CONSTANT_SLOPE = 1 / 8;
const NO_CONSTANT_OTHER_COEFFICIENT = 1 / 4;
const NO_CONSTANT_SCALES = [2, 4, 0.5];

const numberAt = (table: CellValue[][], row: number, column: number): number => {
  const value = table[row]?.[column];
  assert.equal(typeof value, "number", JSON.stringify(table[0]));
  return Number(value);
};
const isNear = (value: number, reference: number, tolerance = RELATIVE_TOLERANCE): boolean => Math.abs(value - reference) <= tolerance * Math.abs(reference);

describe("GLM's start without a constant column, where it fits", () => {
  it("starts a binomial identity fit without a constant inside the range, so it fits in any units", () => {
    const formula = '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)';
    [...EDGE_SCALES, ...NO_CONSTANT_SCALES].forEach((scale) => {
      const table = spilledBeside(
        formula,
        NO_CONSTANT_OUTCOMES.map((y, row) => [y, scale * (NO_CONSTANT_X[row] ?? 0), NO_CONSTANT_OTHER[row] ?? 0]),
      );
      const [slope, other] = [numberAt(table, 1, COEFFICIENT_COLUMN) * scale, numberAt(table, 2, COEFFICIENT_COLUMN)];
      assert.ok(isNear(slope, NO_CONSTANT_SLOPE) && isNear(other, NO_CONSTANT_OTHER_COEFFICIENT), `at ${scale}: ${slope}, ${other}`);
    });
  });
});

describe("GLM's start without a constant column, taken only where clearly inside", () => {
  it("fits Codex's no-constant identity cases the same in every unit", () => {
    PROJECTED_START_CASES.forEach(({ formula, rows, expected }) =>
      PROJECTED_START_SCALES.forEach((scale) => {
        const table = spilledBeside(formula, rows(scale));
        const answers = [numberAt(table, 1, COEFFICIENT_COLUMN) * scale, numberAt(table, 2, COEFFICIENT_COLUMN)];
        assert.ok(
          answers.every((answer, at) => isNear(answer, expected[at] ?? 0, PROJECTED_START_TOLERANCE)),
          `${formula} at ${scale}: ${answers}`,
        );
      }),
    );
  });
});

describe("GLM's projected start judged in each column's own units", () => {
  it("gives one verdict where the projected mean lies near the margin", () => {
    const formula = '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)';
    const answers = PROPORTIONAL_SCALES.map((scale) => {
      const rows = NO_CONSTANT_OUTCOMES.map((y, row) => [y, scale * (NO_CONSTANT_X[row] ?? 0), NEAR_MARGIN_OTHER[row] ?? 0]);
      const table = spilledBeside(formula, rows);
      return [table[1]?.[1], table[2]?.[1]].map((value, at) => (typeof value === "number" && at === 0 ? value * scale : value));
    });
    const [first] = answers;
    answers.forEach((answer) =>
      assert.ok(
        answer.every((value, at) => typeof value === "number" && isNear(value, Number(first?.[at]))),
        JSON.stringify(answers),
      ),
    );
  });
});

describe("GLM's start without a constant column, where it is not taken", () => {
  it("gives one verdict in every unit where the projected start lies on the range's edge", () => {
    const formula = '=GLM(A1:A4,B1:C4,"binomial","identity",FALSE)';
    const verdicts = ON_EDGE_SCALES.map((scale) => {
      const rows = NO_CONSTANT_OUTCOMES.map((y, row) => [y, scale * (NO_CONSTANT_X[row] ?? 0), ON_EDGE_OTHER[row] ?? 0]);
      return spilledBeside(formula, rows)[0]?.[0];
    });
    assert.deepEqual(
      verdicts,
      verdicts.map(() => "#NUM!"),
    );
  });

  it("keeps refusing a fit without a constant whose log-likelihood is not concave", () => {
    NOT_CONCAVE_FITS.forEach(({ formula, rows }) => assert.equal(spilledBeside(formula, rows)[0]?.[0], "#NUM!", formula));
  });
});
