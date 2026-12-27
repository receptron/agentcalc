// GLM's binomial identity fit answered only from a side whose upper tail 1 − μ is resolved: a row with no successes
// keeps the first fit on the successes, though every fitted mean there is within one failure of 1.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { complementedSide, predictorsResolved, tailResolved } from "../../src/engine/functions/glm-complement-math.ts";
import { nearestOf, ratio } from "../../src/engine/functions/exactRational.ts";

const FORMULA = '=GLM(A1:A3,B1:B3,"binomial","identity",FALSE,,,C1:C3)';
// #677's rows (successes, x, trials): one failure in all the trials, beside a row with none of its one trial.
const MANY_TRIALS = 800000000000000;
const ONE_FAILURE_ROWS = [
  [0, 1, 1],
  [MANY_TRIALS, 1, MANY_TRIALS],
  [1, 1, 1],
];
const COMPLEMENTED_ROWS = ONE_FAILURE_ROWS.map(([successes = 0, x = 0, trials = 0]) => [trials - successes, x, trials]);
const TOTAL_TRIALS = MANY_TRIALS + 2;
// The fitted mean is 1 − 1/N exactly, so its SE is √((N − 1)/N)/N and Pearson's χ² is N, N the total trials.
const EXPECTED_SE = Math.sqrt((TOTAL_TRIALS - 1) / TOTAL_TRIALS) / TOTAL_TRIALS;
const EXPECTED_PEARSON = TOTAL_TRIALS;
// The SE's square root and quotients round a few times; Pearson's sum rounds once per row.
const RELATIVE_TOLERANCE = 1e-14;
const COEFFICIENT_ROW = 1;
const PEARSON_ROW = 4;
const isNear = (value: unknown, reference: number): boolean => typeof value === "number" && Math.abs(value - reference) <= RELATIVE_TOLERANCE * reference;

describe("GLM's binomial identity fit whose fitted means sit near 1 beside a row without successes", () => {
  const table = spilledBeside(FORMULA, ONE_FAILURE_ROWS);
  const complemented = spilledBeside(FORMULA, COMPLEMENTED_ROWS);

  it("rounds the coefficient once from the counts", () => {
    assert.equal(table[COEFFICIENT_ROW]?.[1], nearestOf(ratio(BigInt(TOTAL_TRIALS - 1), BigInt(TOTAL_TRIALS)), 0));
  });

  it("gives the standard error and Pearson's χ² of the exact fitted mean", () => {
    assert.ok(isNear(table[COEFFICIENT_ROW]?.[2], EXPECTED_SE), String(table[COEFFICIENT_ROW]?.[2]));
    assert.ok(isNear(table[PEARSON_ROW]?.[1], EXPECTED_PEARSON), String(table[PEARSON_ROW]?.[1]));
  });

  it("gives the complemented input's standard error and Pearson's χ²", () => {
    assert.equal(table[COEFFICIENT_ROW]?.[2], complemented[COEFFICIENT_ROW]?.[2]);
    assert.equal(table[PEARSON_ROW]?.[1], complemented[PEARSON_ROW]?.[1]);
  });
});

// Codex's rows (successes, x, trials): a group near each edge on either side, so neither side resolves 1 − μ.
const BOTH_EDGES_TRIALS = [1e14, 8e14];
const bothEdgesRows = (trials: number): number[][] => [
  [0, 0, trials],
  [1, 0, 1],
  [0, 1, 1],
  [trials, 1, trials],
];
// Codex's rows: the failure side is chosen and its means are far from both edges, so #692's exact constant stands.
const RESOLVED_FAILURE_ROWS = [[9, 3, 10], ...[0, 1, 2, 3].map(() => [2, 3, 10])];
const EXACT_CONSTANT = nearestOf(ratio(17n, 150n), 0);

describe("GLM's binomial identity fit where neither side resolves its upper tail", () => {
  BOTH_EDGES_TRIALS.forEach((trials) => {
    it(`is #NUM! with groups near both edges of ${trials} trials`, () => {
      assert.equal(spilledBeside('=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)', bothEdgesRows(trials))[0]?.[0], "#NUM!");
    });
  });

  it("keeps a resolved failure side and its exact constant", () => {
    const table = spilledBeside('=GLM(A1:A5,B1:B5,"binomial","identity",FALSE,,,C1:C5)', RESOLVED_FAILURE_ROWS);
    assert.equal(table[COEFFICIENT_ROW]?.[1], EXACT_CONSTANT);
  });
});

// Codex's rows: the retried side forms the x = 3 group's mean by cancellation, so its Pearson χ² loses digits.
const CANCELLING_GROUP = 2 ** 34 - 1;
const cancellingRows = [
  [0, 2, CANCELLING_GROUP],
  [5 * CANCELLING_GROUP, 2, 5 * CANCELLING_GROUP],
  [0, 3, 1],
  [CANCELLING_GROUP, 3, CANCELLING_GROUP],
];
// Codex's rows: the failure side is tried first and the fit comes back to the successes, still constant-only.
const REVERSED_ROWS = [[199999999, 3, 200000000], ...[0, 1, 2, 3].map(() => [51000000, 3, 2 ** 53])];
const REVERSED_CONSTANT = nearestOf(ratio(403999999n, 3n * (4n * 2n ** 53n + 200000000n)), 0);
const REVERSED_TRIALS = 4 * 2 ** 53 + 200000000;
const REVERSED_ENTRY = 3;
// Main's standard error misses the closed form by more than this; a fit on the successes meets it.
const REVERSED_SE_TOLERANCE = 1e-12;
// Codex's rows: the retried predictor at (1, 20000) cancels terms near 10⁴ to a mean within 2·10⁻⁸ of 1.
const upperCancellingRows = [
  [0, 0, 0, 1],
  [99999999, 0, 0, 99999999],
  [0, 1, 20000, 49999999],
  [1, 1, 20000, 1],
  [625000000000000, 1, 20001, 1250000000000000],
  [625000000000000, 1, 20001, 1250000000000000],
];
// Codex's rows: the retry's information has a diagonal near 10¹⁶ beside a difference near 10⁶.
const inflatedRows = [
  [0, 0, 4],
  [1996, 0, 1996],
  [0, 1, 1],
  [99999999, 1, 99999999],
];

describe("GLM's binomial identity fit retried onto its other side", () => {
  it("is #NUM! where the retry forms a mean by cancellation", () => {
    assert.equal(spilledBeside('=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)', cancellingRows)[0]?.[0], "#NUM!");
  });

  it("keeps the exact constant on a retry back onto the successes", () => {
    const table = spilledBeside('=GLM(A1:A5,B1:B5,"binomial","identity",FALSE,,,C1:C5)', REVERSED_ROWS);
    assert.equal(table[COEFFICIENT_ROW]?.[1], REVERSED_CONSTANT);
    const share = 403999999 / REVERSED_TRIALS;
    const closedForm = Math.sqrt((share * (1 - share)) / REVERSED_TRIALS) / REVERSED_ENTRY;
    assert.ok(Math.abs(Number(table[COEFFICIENT_ROW]?.[2]) / closedForm - 1) < REVERSED_SE_TOLERANCE);
  });

  it("is #NUM! where the retry's mean cancels against its upper tail", () => {
    assert.equal(spilledBeside('=GLM(A1:A6,B1:C6,"binomial","identity",,,,D1:D6)', upperCancellingRows)[0]?.[0], "#NUM!");
  });

  it("is #NUM! where the retry's covariance loses its digits through the inverse", () => {
    assert.equal(spilledBeside('=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)', inflatedRows)[0]?.[0], "#NUM!");
  });
});

// Codex's rows: two near-equal groups whose slope is a difference of failure means no check certifies.
const NEAR_EQUAL_TRIALS = 800000000000000;
const nearEqualRows = (x: number): number[][] => [
  [0, 0, 1],
  [NEAR_EQUAL_TRIALS - 1, 0, NEAR_EQUAL_TRIALS - 1],
  [0, x, 1],
  [NEAR_EQUAL_TRIALS, x, NEAR_EQUAL_TRIALS],
];
const NEAR_EQUAL_SCALES = [1, 1e-30];

describe("GLM's binomial identity retry with more than one column", () => {
  NEAR_EQUAL_SCALES.forEach((x) => {
    it(`is #NUM! for near-equal groups at x = ${x}`, () => {
      assert.equal(spilledBeside('=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)', nearEqualRows(x))[0]?.[0], "#NUM!");
    });
  });
});

describe("predictorsResolved", () => {
  it("holds only where each predictor's rounding is within √ε of its mean", () => {
    assert.equal(predictorsResolved([[1, 1]], [0.25], [0.25, 0.25]), true);
    assert.equal(predictorsResolved([[1], [1]], [0.5, -0.5 + 2 ** -34], [2 ** -34]), false);
    assert.equal(predictorsResolved([[1], [1]], [0.5, 0.5 - 2 ** -34], [1 - 2 ** -34]), false);
  });
});

describe("tailResolved", () => {
  it("holds where every mean's rounding is within √ε of its upper tail", () => {
    assert.equal(tailResolved([0.5, 1 - 2 ** -20]), true);
    assert.equal(tailResolved([2 ** -60, 0.25]), true);
    assert.equal(tailResolved([0.5, 1 - 2 ** -30]), false);
    assert.equal(tailResolved([1]), false);
    assert.equal(tailResolved([1 - 2 ** -26]), true);
    assert.equal(tailResolved([1 - 2 ** -26 + 2 ** -53]), false);
  });

  it("holds without means", () => {
    assert.equal(tailResolved([]), true);
  });
});

describe("complementedSide", () => {
  it("reflects rows without successes too, through the constant column", () => {
    assert.deepEqual(complementedSide([0, 3], [2, 4], [[1, 1]]), { failures: [1, 1 / 4], constant: { column: 0, entry: 1 } });
  });

  it("is null without a constant column or where a row's failures are not exact", () => {
    assert.equal(complementedSide([1, 3], [2, 4], [[1, 2]]), null);
    assert.equal(complementedSide([0.1, 3], [2 ** 60, 4], [[1, 1]]), null);
  });
});
