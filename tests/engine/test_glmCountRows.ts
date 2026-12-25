// A count fit's rows (glm-rows-math.ts): refused before IRLS where a column is nonzero, of one sign, only at zero
// counts, the rule both ways and the refusal taken before any walk; and merged by design with each column's Σ x·w·y
// kept exactly, so IRLS works per design, not per row.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { countRows, countsSeparate } from "../../src/engine/functions/glm-rows-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { exactSum } from "../../src/engine/functions/exact-residual-math.ts";
import { fitGlm } from "../../src/engine/functions/glm-math.ts";
import { glmModel } from "../../src/engine/functions/glm-model.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// Rows enough, of distinct counts no merge joins, that a walk toward a separated count fit's optimum would take seconds.
const SEPARATED_ROWS = 5000;

// Rows of two designs, of distinct counts near 1 and near 10^250: IRLS takes a mean per design, not per row.
const TWO_DESIGN_ROWS = 1000;
const FAR_COUNT_SCALE = 1e250;
// Mean evaluations allowed per row over the whole fit: the starting step, the polish and the summary each take one
// per row, where a walk over the rows would take one per row and step.
const MEANS_PER_ROW = 10;
// Each slope is ln of its design's mean count, to within this.
const SLOPE_TOLERANCE = 1e-12;

/** The model, with its link's means counted. */
function countedModel(): { model: ReturnType<typeof glmModel>; counted: { calls: number } } {
  const model = glmModel("poisson", "log", 1);
  const counted = { calls: 0 };
  const mean = (eta: number): number => {
    counted.calls += 1;
    return model.link.mean(eta);
  };
  return { model: { ...model, link: { ...model.link, mean } }, counted };
}

describe("countsSeparate: a column nonzero, of one sign, only at weighted zero counts", () => {
  it("is true for one sign of x at zero counts only, whatever the sign", () => {
    assert.equal(countsSeparate([0, 3, 0], [1, 1, 1], [1, 0, 2]), true);
    assert.equal(countsSeparate([0, 3, 0], [1, 1, 1], [-1, 0, -0.5]), true);
  });

  it("is false where a positive count shares the column, or x takes both signs", () => {
    assert.equal(countsSeparate([0, 3, 0], [1, 1, 1], [1, 1, 2]), false);
    assert.equal(countsSeparate([0, 3, 0], [1, 1, 1], [1, 0, -2]), false);
  });

  it("is false for a column of zeros, an empty one, or one whose rows all weigh 0", () => {
    assert.equal(countsSeparate([0, 3], [1, 1], [0, 0]), false);
    assert.equal(countsSeparate([], [], []), false);
    assert.equal(countsSeparate([0, 3], [0, 0], [1, 1]), false);
  });

  it("ignores a row of weight 0, and is false for a negative weight or a non-number count", () => {
    assert.equal(countsSeparate([0, 3], [1, 0], [1, 1]), true);
    assert.equal(countsSeparate([0, 0], [1, -1], [1, 1]), false);
    assert.equal(countsSeparate([0, Number.NaN], [1, 1], [1, 1]), false);
  });

  it("answers a column separated on zero counts without one mean taken, where a walk would take one per row and step", () => {
    const { model, counted } = countedModel();
    const ys = Array.from({ length: SEPARATED_ROWS }, (_, at) => (at % 2 === 0 ? 0 : 1 + at));
    const design = [ys.map(() => 1), ys.map((_, at) => (at % 2 === 0 ? 1 : 0))];
    assert.equal(fitGlm({ ys, weights: ys.map(() => 1), design }, model), NUM_ERROR);
    assert.equal(counted.calls, 0);
  });

  it("answers #NUM! at once for many rows of a column separated on zero counts, both formulas, and fits a control", () => {
    const rows = Array.from({ length: SEPARATED_ROWS }, (_, at) => (at % 2 === 0 ? [0, 1] : [1 + at, 0]));
    const control = rows.map((pair, at) => (at === 0 ? [2, 1] : pair));
    [`POISSON.REG(A1:A${SEPARATED_ROWS},B1:B${SEPARATED_ROWS})`, `GLM(A1:A${SEPARATED_ROWS},B1:B${SEPARATED_ROWS},"poisson","log")`].forEach((formula) => {
      assert.deepEqual(spilledBeside(`=${formula}`, rows)[0], ["#NUM!"], formula);
      assert.equal(typeof spilledBeside(`=${formula}`, control).find((line) => line[0] === "x1")?.[1], "number", formula);
    });
  });
});

describe("countRows: a count fit's rows merged by design, each column's Σ x·w·y kept exactly", () => {
  it("merges rows of one design whatever their counts, and keeps their weights' sum", () => {
    const rows = countRows([1, 2, 3], [1, 0.5, 1], [[1, 1, 2]]);
    assert.deepEqual([rows.counts, rows.weights, rows.design], [[2, 1], [1.5, 1], [[1, 2]]]);
  });

  it("keeps Σ x·y exactly where its terms cancel past the doubles' precision", () => {
    const rows = countRows([1e300, 1, 1e300], [1, 1, 1], [[1, 1, -1]]);
    const pieces = rows.outcomeParts[0] ?? [];
    assert.equal(exactSum(pieces.map(([value, power]) => timesPowerOfTwo(value, power))), 1);
  });

  it("keeps no piece for a column of zeros, a zero count or a zero weight", () =>
    assert.deepEqual(countRows([0, 5, 7], [1, 0, 1], [[1, 1, 0]]).outcomeParts, [[]]));

  it("fits two designs of many distinct counts at their means, with a mean evaluation per row and not per row and step", () => {
    const { model, counted } = countedModel();
    const ys = Array.from({ length: TWO_DESIGN_ROWS }, (_, at) => (at % 2 === 1 ? 1 + at : (1 + at) * FAR_COUNT_SCALE));
    const design = [ys.map((_, at) => (at % 2 === 1 ? 1 : 0)), ys.map((_, at) => (at % 2 === 1 ? 0 : 1))];
    const fit = fitGlm({ ys, weights: ys.map(() => 1), design }, model);
    const average = (odd: boolean): number => ys.filter((_, at) => at % 2 === (odd ? 1 : 0)).reduce((total, y) => total + y, 0) / (TWO_DESIGN_ROWS / 2);
    assert.ok("coefficients" in fit, "fits");
    assert.ok(Math.abs((fit.coefficients[0] ?? 0) - Math.log(average(true))) < SLOPE_TOLERANCE, `${fit.coefficients[0]}`);
    assert.ok(Math.abs((fit.coefficients[1] ?? 0) - Math.log(average(false))) < SLOPE_TOLERANCE, `${fit.coefficients[1]}`);
    assert.ok(counted.calls <= MEANS_PER_ROW * TWO_DESIGN_ROWS, `${counted.calls} means`);
  });
});
