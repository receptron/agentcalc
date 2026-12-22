// CONFORMAL.INTERVAL and CONFORMAL.SET: worked examples and refusals. Reference values are in
// test_conformalReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";
import { conformalThreshold } from "../../src/engine/functions/conformal-math.ts";

const spilled = (formula: string): unknown[][] => spilledBeside(formula, [[0]]);
const RESIDUALS = "{1;2;3;4;5;6;7;8;9;10}";
const ZEROS = "{0;0;0;0;0;0;0;0;0;0}";

describe("CONFORMAL.INTERVAL", () => {
  it("widens each new prediction by the ⌈(1 − α)(n + 1)⌉-th smallest residual", () => {
    assert.deepEqual(spilled(`=CONFORMAL.INTERVAL(${RESIDUALS}, ${ZEROS}, {0;100})`), [
      [-10, 10],
      [90, 110],
    ]);
    assert.deepEqual(spilled(`=CONFORMAL.INTERVAL(${RESIDUALS}, ${ZEROS}, 0, 0.2)`), [[-9, 9]]);
    assert.equal(conformalThreshold([3, 1, 2], 0.5), 2);
    assert.equal(conformalThreshold([3, 1, 2], 0.2), undefined);
  });

  it("widens a quantile band side by side at α/2, or both sides at α when symmetric", () => {
    const [actual, bands] = ["{1;2;3;4}", "{2,3;2,3;2,3;2,3}"];
    assert.deepEqual(spilled(`=CONFORMAL.INTERVAL(${actual}, ${bands}, {2,3}, 0.6, "cqr")`), [[1, 4]]);
    assert.deepEqual(spilled(`=CONFORMAL.INTERVAL(${actual}, ${bands}, {2,3}, 0.6, "cqr-symmetric")`), [[2, 3]]);
  });

  it("refuses too few calibration points for α, a bad α, mismatched shapes and an unknown method", () => {
    expectAll([
      [`=CONFORMAL.INTERVAL(${RESIDUALS}, ${ZEROS}, 0, 0.05)`, "#NUM!"],
      [`=CONFORMAL.INTERVAL(${RESIDUALS}, ${ZEROS}, 0, 0)`, "#NUM!"],
      [`=CONFORMAL.INTERVAL(${RESIDUALS}, ${ZEROS}, 0, 1)`, "#NUM!"],
      ["=CONFORMAL.INTERVAL({1;2}, {1;2;3}, 0)", "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;2}, {1,2;3,4}, 0)", "#VALUE!"],
      ['=CONFORMAL.INTERVAL({1;2}, {1;2}, {1;2}, 0.5, "cqr")', "#VALUE!"],
      ['=CONFORMAL.INTERVAL({1;2}, {1;2}, 0, 0.5, "bayes")', "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;#N/A}, {1;2}, 0, 2)", "#N/A"],
      ['=CONFORMAL.INTERVAL({1;2}, {1;"a"}, 0)', "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1E308;-1E308}, {-1E308;1E308}, 0, 0.5)", "#NUM!"],
    ]);
  });
});

describe("CONFORMAL.SET", () => {
  const [labels, probabilities] = ["{1;2;1;2}", "{0.9,0.1;0.2,0.8;0.6,0.4;0.3,0.7}"];

  it("admits each class whose 1 − p is within the calibration threshold", () => {
    assert.deepEqual(spilled(`=CONFORMAL.SET(${labels}, ${probabilities}, {0.5,0.5;0.7,0.3;0.6,0.4}, 0.2)`), [
      [false, false],
      [true, false],
      [true, false],
    ]);
  });

  it("refuses a label outside the classes, a probability outside [0, 1] and mismatched widths", () => {
    expectAll([
      [`=CONFORMAL.SET({1;3;1;2}, ${probabilities}, {0.5,0.5}, 0.2)`, "#NUM!"],
      [`=CONFORMAL.SET({1;1.5;1;2}, ${probabilities}, {0.5,0.5}, 0.2)`, "#NUM!"],
      [`=CONFORMAL.SET(${labels}, ${probabilities}, {1.5,0.5}, 0.2)`, "#NUM!"],
      [`=CONFORMAL.SET(${labels}, ${probabilities}, {0.5,0.3,0.2}, 0.2)`, "#VALUE!"],
      [`=CONFORMAL.SET({1;2;1}, ${probabilities}, {0.5,0.5}, 0.2)`, "#VALUE!"],
      [`=CONFORMAL.SET(${labels}, ${probabilities}, {0.5,0.5}, 0.1)`, "#NUM!"],
    ]);
  });
});
