// The pure rules GLM's IRLS settles by (glm-settle-math.ts): each row's predictor move against its own size, the
// rounding a move carries through the weighted hat matrix, a row's size, and the constant column a start goes through.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { constantEntry, hatRounding, predictorSettled, settlingSize, STEP_SHARE, termSize } from "../../src/engine/functions/glm-settle-math.ts";
import { correctionAccepted, correctionRounding, projectedCorrectionRounding } from "../../src/engine/functions/glm-observed-math.ts";
import { inverse } from "../../src/engine/functions/matrix-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

// A small predictor's units, and a far larger row's rounding beside it.
const TINY_OUTCOME = 1e-8;
const HUGE_COUNT = 1e155;
// A group's weight vanishing as its means run to the family's edge.
const EDGE_MEAN = 1e-12;
// Unit sums carry only a few ulps of rounding.
const UNIT_SUM_ROUNDING = 1e-14;

const isNear = (value: number, reference: number, tolerance: number): boolean => Math.abs(value - reference) <= tolerance * Math.abs(reference);

/** A rounding for each row from a list, as predictorSettled reads it. */
const roundingOf =
  (roundings: readonly number[]) =>
  (row: number): number =>
    roundings[row] ?? Number.NaN;

describe("IRLS's settling and start", () => {
  it("settles each row's predictor move against its own size, and against 1 where the predictor is dimensionless", () => {
    assert.equal(predictorSettled([STEP_SHARE * TINY_OUTCOME], [TINY_OUTCOME], true, roundingOf([0])), true);
    assert.equal(predictorSettled([STEP_SHARE * TINY_OUTCOME, 0], [TINY_OUTCOME / 2, 1], true, roundingOf([0, 0])), false);
    assert.equal(predictorSettled([STEP_SHARE / 2], [TINY_OUTCOME], false, roundingOf([0])), true);
    assert.equal(predictorSettled([STEP_SHARE * 2], [TINY_OUTCOME], false, roundingOf([0])), false);
  });

  it("settles a row whose terms vanish within the rounding its move carries, and no further", () => {
    assert.equal(predictorSettled([TINY_OUTCOME], [0], true, roundingOf([TINY_OUTCOME])), true);
    assert.equal(predictorSettled([2 * TINY_OUTCOME], [0], true, roundingOf([TINY_OUTCOME])), false);
    assert.equal(predictorSettled([-TINY_OUTCOME], [0], true, roundingOf([TINY_OUTCOME])), true);
  });

  it("does not settle on a move, size or rounding that is not finite", () => {
    assert.equal(predictorSettled([Number.NaN], [1], false, roundingOf([0])), false);
    assert.equal(predictorSettled([0], [Number.NaN], true, roundingOf([0])), false);
    assert.equal(predictorSettled([Infinity], [Infinity], true, roundingOf([0])), false);
    assert.equal(predictorSettled([0], [Infinity], false, roundingOf([0])), false);
    assert.equal(predictorSettled([-Infinity], [1], false, roundingOf([0])), false);
    assert.equal(predictorSettled([1], [1], false, roundingOf([Number.NaN])), false);
    assert.equal(predictorSettled([1], [1], false, roundingOf([])), false);
  });
});

describe("the rounding a step's move carries", () => {
  it("bounds a move's rounding by its row of the weighted hat matrix times each row's residual rounding", () => {
    const mean = [[1, 1]];
    assert.ok(isNear(hatRounding(mean, [[1 / 2]], [1, 1], [1, 3], 0), 4 * Number.EPSILON * 2, UNIT_SUM_ROUNDING));
    assert.equal(hatRounding(mean, [[1 / 2]], [1, 1], [0, 0], 1), 0);
    assert.ok(Number.isNaN(hatRounding(mean, [[1 / 2]], [1, 1], [Number.NaN, 1], 0)));
  });

  it("reads a row's rounding only once its share has not settled it, and stops at the first unsettled row", () => {
    const read: number[] = [];
    const reading = (row: number): number => {
      read.push(row);
      return 0;
    };
    assert.equal(predictorSettled([0, 1, 1], [1, 1, 1], false, reading), false);
    assert.deepEqual(read, [1]);
  });
});

describe("the weighted hat matrix's rounding", () => {
  it("carries no rounding across rows that no column joins, however large theirs", () => {
    const groups = [
      [1, 0],
      [0, 1],
    ];
    assert.equal(
      hatRounding(
        groups,
        [
          [1, 0],
          [0, 1],
        ],
        [1, 1],
        [1, HUGE_COUNT],
        0,
      ),
      4 * Number.EPSILON,
    );
  });

  it("stays bounded as one group's weights vanish, where √(x·H⁻¹·x) would not", () => {
    const shared = [
      [1, 1, 1, 1],
      [0, 0, 1, 1],
    ];
    const vanishing = EDGE_MEAN;
    const information = [
      [2 + 2 * vanishing, 2 * vanishing],
      [2 * vanishing, 2 * vanishing],
    ];
    const determinant = (information[0]?.[0] ?? 0) * (information[1]?.[1] ?? 0) - (information[0]?.[1] ?? 0) ** 2;
    const covariance = [
      [(information[1]?.[1] ?? 0) / determinant, -(information[0]?.[1] ?? 0) / determinant],
      [-(information[1]?.[0] ?? 0) / determinant, (information[0]?.[0] ?? 0) / determinant],
    ];
    const rounding = hatRounding(shared, covariance, [1, 1, vanishing, vanishing], [1, 1, 1, 1], 2);
    assert.ok(rounding <= 4 * Number.EPSILON * 2 * (1 + UNIT_SUM_ROUNDING), `${rounding}`);
  });
});

describe("a row's size and the constant column", () => {
  it("reads a dimensionless predictor's size as at least 1", () => {
    assert.equal(settlingSize(TINY_OUTCOME, false), 1);
    assert.equal(settlingSize(TINY_OUTCOME, true), TINY_OUTCOME);
    assert.ok(Number.isNaN(settlingSize(Number.NaN, true)));
  });

  it("sizes a predictor by its terms' magnitudes, a missing coefficient as 0", () => {
    assert.equal(termSize([1, 2], [3, -4]), 11);
    assert.equal(termSize([1, 2], [3]), 3);
    assert.equal(termSize([], []), 0);
  });

  it("finds a constant column in any units, and none where every column varies or is 0", () => {
    assert.deepEqual(
      constantEntry([
        [1, 2],
        [-3, -3],
      ]),
      { column: 1, entry: -3 },
    );
    assert.deepEqual(
      constantEntry([
        [0, 0],
        [1, 2],
      ]),
      null,
    );
    assert.deepEqual(constantEntry([[Infinity, Infinity]]), null);
    assert.deepEqual(constantEntry([]), null);
  });
});

// An uncentered year beside the constant: (XᵀX)⁻¹ has entries near 1e6 of opposite sign that cancel along any row.
const YEAR_COLUMNS = [
  [1, 1, 1],
  [2020, 2021, 2022],
];
const YEAR_SCORES = [1, -2, 1];
// How far below the per-column bound the projection must fall here: the entries cancel by about the year's square.
const YEAR_BOUND_RATIO = 1000;

describe("a correction's rounding projected through the inverse curvature", () => {
  it("cancels H⁻¹'s opposite entries along each row, and never exceeds the per-column bound", () => {
    const covariance = inverse(YEAR_COLUMNS.map((left) => YEAR_COLUMNS.map((right) => left.reduce((total, x, row) => total + x * (right[row] ?? 0), 0))));
    assert.ok(!isSpreadsheetErrorValue(covariance));
    const perColumn = correctionRounding(YEAR_COLUMNS, covariance, YEAR_SCORES);
    [0, 1, 2].forEach((row) => {
      const projected = projectedCorrectionRounding(YEAR_COLUMNS, covariance, YEAR_SCORES, row);
      assert.ok(projected > 0 && projected * YEAR_BOUND_RATIO < (perColumn[row] ?? 0), `${row}: ${projected} against ${perColumn[row]}`);
    });
  });

  it("consults the tighter rounding only for a row the first one refuses", () => {
    const edge = (coordinate: number): number => coordinate;
    const refused = { coordinate: 1, correction: 0, rounding: 2 };
    assert.equal(correctionAccepted([refused], edge), false);
    assert.equal(correctionAccepted([{ ...refused, tighterRounding: () => 0 }], edge), true);
    assert.equal(correctionAccepted([{ ...refused, tighterRounding: () => 3 }], edge), false);
    const accepted = { coordinate: 1, correction: 0, rounding: 0, tighterRounding: (): number => assert.fail("not consulted") };
    assert.equal(correctionAccepted([accepted], edge), true);
  });
});
