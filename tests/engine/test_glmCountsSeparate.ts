// A count fit refused before IRLS where a column is nonzero, of one sign, only at zero counts (glm-rows-math.ts):
// the rule both ways, and the refusal taken before any walk over the rows.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { countsSeparate } from "../../src/engine/functions/glm-rows-math.ts";
import { fitGlm } from "../../src/engine/functions/glm-math.ts";
import { glmModel } from "../../src/engine/functions/glm-model.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// Rows enough, of distinct counts no merge joins, that a walk toward a separated count fit's optimum would take seconds.
const SEPARATED_ROWS = 5000;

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
    const model = glmModel("poisson", "log", 1);
    const counted = { calls: 0 };
    const countingModel = {
      ...model,
      link: {
        ...model.link,
        mean: (eta: number): number => {
          counted.calls += 1;
          return model.link.mean(eta);
        },
      },
    };
    const ys = Array.from({ length: SEPARATED_ROWS }, (_, at) => (at % 2 === 0 ? 0 : 1 + at));
    const design = [ys.map(() => 1), ys.map((_, at) => (at % 2 === 0 ? 1 : 0))];
    assert.equal(fitGlm({ ys, weights: ys.map(() => 1), design }, countingModel), NUM_ERROR);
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
