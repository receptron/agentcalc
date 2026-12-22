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

  it("refuses too few calibration points for α as MAPIE does, at α/2 too for the default CQR", () => {
    const [actual, bands] = ["{1;2;3;4;5;6;7;8;9}", "{0,1;0,1;0,1;0,1;0,1;0,1;0,1;0,1;0,1}"];
    expectAll([
      ["=CONFORMAL.INTERVAL({1;2;3}, {0;0;0}, 0, 0.25)", "#NUM!"],
      ["=CONFORMAL.INTERVAL({1;2;3}, {0;0;0}, 0, 0.8)", "#NUM!"],
      [`=CONFORMAL.INTERVAL(${actual}, ${bands}, {0,1}, 0.2, "cqr")`, "#NUM!"],
    ]);
    assert.deepEqual(spilled("=CONFORMAL.INTERVAL({1;2;3}, {0;0;0}, 0, 1/3)"), [[-3, 3]]);
    assert.deepEqual(spilled("=CONFORMAL.INTERVAL({1;2;3;4;5;6}, {0;0;0;0;0;0}, 0, 1/6)"), [[-6, 6]]);
    assert.deepEqual(spilled(`=CONFORMAL.INTERVAL(${actual}, ${bands}, {0,1}, 0.2, "cqr-symmetric")`), [[-7, 8]]);
  });

  it("takes cal_actual as one row as well as one column", () => {
    assert.deepEqual(spilled(`=CONFORMAL.INTERVAL({1,2,3,4,5,6,7,8,9,10}, ${ZEROS}, 0, 0.2)`), [[-9, 9]]);
  });

  it("spills a bound past the largest double as #NUM! in its own cell", () => {
    assert.deepEqual(spilled("=CONFORMAL.INTERVAL({1E308;0}, {0;0}, {0;1E308}, 0.5)"), [
      [-1e308, 1e308],
      [0, "#NUM!"],
    ]);
  });
});

describe("CONFORMAL.INTERVAL's arguments", () => {
  it("refuses a bad α, mismatched shapes and an unknown method, the earliest argument first", () => {
    expectAll([
      [`=CONFORMAL.INTERVAL(${RESIDUALS}, ${ZEROS}, 0, 0.05)`, "#NUM!"],
      [`=CONFORMAL.INTERVAL(${RESIDUALS}, ${ZEROS}, 0, 0)`, "#NUM!"],
      [`=CONFORMAL.INTERVAL(${RESIDUALS}, ${ZEROS}, 0, 1)`, "#NUM!"],
      ["=CONFORMAL.INTERVAL({1;2}, {1;2;3}, 0)", "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;2}, {1,2;3,4}, 0)", "#VALUE!"],
      ['=CONFORMAL.INTERVAL({1;2}, {1;2}, {1;2}, 0.5, "cqr")', "#VALUE!"],
      ['=CONFORMAL.INTERVAL({1;2;3;4}, {2,3;2,3;2,3;2,3}, {2;3}, 0.6, "cqr")', "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;2;3}, {0,0,0}, {10,20}, 0.5)", "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;2}, {0;0}, {10,20}, 0.5)", "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;2;3}, {0;0}, 0, 0)", "#VALUE!"],
      ['=CONFORMAL.INTERVAL({1;2;3;4}, {1;2;3;4}, {2,3}, 0.5, "cqr")', "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1,2;3,4}, {0;0;0;0}, 0, 0.5)", "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;2}, {0,0;0,0}, 0, 0)", "#NUM!"],
      ["=CONFORMAL.INTERVAL({1;2}, {0,0;0,0}, 0, 0.5, #N/A)", "#N/A"],
      ["=CONFORMAL.INTERVAL({1;2}, {0;0}, 0, 0, #N/A)", "#NUM!"],
      ["=CONFORMAL.INTERVAL({1;2}, {0;0}, 0, #N/A)", "#N/A"],
      ["=CONFORMAL.INTERVAL({1;2}, {0;0}, 0, 1, #N/A)", "#NUM!"],
      ['=CONFORMAL.INTERVAL({1;2;3;4}, {0,1;0,1;0,1;0,1}, {0,1}, 1.2, "cqr")', "#NUM!"],
      ["=CONFORMAL.INTERVAL({1,2;3,4}, #N/A, 0, 0.5)", "#VALUE!"],
      ["=CONFORMAL.INTERVAL({-1;-1}, {1E17;1E17}, 1E17, 0.5)", "#NUM!"],
      ["=CONFORMAL.INTERVAL({0;0}, {0;1}, 0, -0.5, #N/A)", "#NUM!"],
      ['=CONFORMAL.INTERVAL({0;0}, {0;1}, 0, "bad", #N/A)', "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;2}, {0;0}, #N/A, 0)", "#N/A"],
      ["=CONFORMAL.INTERVAL({1;#REF!}, {0;#N/A}, 0, 0.5)", "#REF!"],
      ["=CONFORMAL.INTERVAL({1;2}, {0;#N/A}, #REF!, 0.5)", "#N/A"],
      ["=CONFORMAL.INTERVAL({1;2}, {0;0;0}, #N/A, 0.5)", "#VALUE!"],
      ['=CONFORMAL.INTERVAL({1;2;3;4}, {0,1,2;0,1,2;0,1,2;0,1,2}, {0,1}, 0.5, "cqr")', "#VALUE!"],
      ['=CONFORMAL.INTERVAL({1;2;3;4}, {0,1;0,1;0,1;0,1}, {0,1,2}, 0.5, "cqr-symmetric")', "#VALUE!"],
      ['=CONFORMAL.INTERVAL({1;2}, {1;2}, 0, 0.5, "bayes")', "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1;#N/A}, {1;2}, 0, 2)", "#N/A"],
      ['=CONFORMAL.INTERVAL({1;2}, {1;"a"}, 0)', "#VALUE!"],
      ["=CONFORMAL.INTERVAL({1E308;-1E308}, {-1E308;1E308}, 0, 0.5)", "#NUM!"],
    ]);
  });
});

describe("CONFORMAL.SET", () => {
  const [labels, probabilities] = ["{1;2;1;2;1}", "{0.9,0.1;0.2,0.8;0.6,0.4;0.3,0.7;0.75,0.25}"];

  it("admits each class whose 1 − p is within the calibration threshold", () => {
    assert.deepEqual(spilled(`=CONFORMAL.SET(${labels}, ${probabilities}, {0.5,0.5;0.7,0.3;0.6,0.4}, 0.2)`), [
      [false, false],
      [true, false],
      [true, false],
    ]);
  });

  it("admits a class past the threshold by MAPIE's 1E-8 allowance and no further", () => {
    assert.deepEqual(spilled(`=CONFORMAL.SET(${labels}, ${probabilities}, {0.599999995,0.400000005}, 0.2)`), [[true, false]]);
    assert.deepEqual(spilled(`=CONFORMAL.SET(${labels}, ${probabilities}, {0.59999998,0.40000002}, 0.2)`), [[false, false]]);
    const nearCut = "{0.00999999,0.99000001;0.0099999900000001,0.9900000099999999}";
    assert.deepEqual(spilled(`=CONFORMAL.SET({1;2}, {0.01,0.99;0.99,0.01}, ${nearCut}, 0.5)`), [
      [false, true],
      [true, true],
    ]);
  });

  it("refuses a label outside the classes, a probability outside [0, 1] or a row not summing to 1, and mismatched widths", () => {
    const halves = "{0.5,0.5;0.5,0.5;0.5,0.5}";
    expectAll([
      [`=CONFORMAL.SET({1;3;1;2;1}, ${probabilities}, {0.5,0.5}, 0.2)`, "#NUM!"],
      [`=CONFORMAL.SET({1;1.5;1;2;1}, ${probabilities}, {0.5,0.5}, 0.2)`, "#NUM!"],
      [`=CONFORMAL.SET(${labels}, ${probabilities}, {1.5,-0.5}, 0.2)`, "#NUM!"],
      [`=CONFORMAL.SET({1;2;1}, ${halves}, {0.9,0.9}, 0.5)`, "#NUM!"],
      ["=CONFORMAL.SET({1;2;1}, {0.5,0.5;0.5,0.6;0.5,0.5}, {0.5,0.5}, 0.5)", "#NUM!"],
      [`=CONFORMAL.SET({1;2;1}, ${halves}, {0.5,0.500011}, 0.5)`, "#NUM!"],
      [`=CONFORMAL.SET(${labels}, ${probabilities}, {0.5,0.3,0.2}, 0.2)`, "#VALUE!"],
      [`=CONFORMAL.SET({1;2;1}, ${probabilities}, {0.5,0.5}, 0.2)`, "#VALUE!"],
      [`=CONFORMAL.SET(${labels}, ${probabilities}, {0.5,0.5}, 0.1)`, "#NUM!"],
      ["=CONFORMAL.SET({0;2;1}, {0.5,0.5;0.5,0.5;0.5,0.5}, #N/A, 0.5)", "#NUM!"],
      [`=CONFORMAL.SET({1;2;1}, ${halves}, {1.000005,0}, 0.5)`, "#NUM!"],
      ["=CONFORMAL.SET({1;2;1}, {-0.000005,1;0.5,0.5;0.5,0.5}, {0.5,0.5}, 0.5)", "#NUM!"],
      [`=CONFORMAL.SET({1,2;1,2}, {0.5,0.5;0.5,0.5;0.5,0.5;0.5,0.5}, {0.5,0.5}, 0.5)`, "#VALUE!"],
      [`=CONFORMAL.SET(${labels}, ${probabilities}, {0.5,0.3,0.2}, 0)`, "#VALUE!"],
      ["=CONFORMAL.SET({1;2}, {0.5,0.5;0.5,0.5}, {0.9,0.9,0.9}, 0.5)", "#VALUE!"],
      ["=CONFORMAL.SET({1;2}, {0.5,0.5;0.5,0.5}, {0.9,0.9}, #N/A)", "#NUM!"],
      ["=CONFORMAL.SET({1;2}, {0.5,0.5;0.5,0.5}, {0.5,0.5}, #N/A)", "#N/A"],
      ["=CONFORMAL.SET({3;2}, {0.5,0.5}, {0.5,0.5}, 0.5)", "#VALUE!"],
      ["=CONFORMAL.SET({1;2}, {0.9,0.9;0.5,0.5}, #N/A, 0.5)", "#NUM!"],
      ["=CONFORMAL.SET({1;#REF!}, {0,1;0,#N/A}, {0,1}, 0.5)", "#REF!"],
      ["=CONFORMAL.SET({1;2}, {0,1;0,#N/A}, #REF!, 0.5)", "#N/A"],
      ["=CONFORMAL.SET({1;2}, {0,1;0,1}, #N/A, 0)", "#N/A"],
      ["=CONFORMAL.SET({1;2}, {0,1;1,0}, 1, 0.5)", "#VALUE!"],
      ['=CONFORMAL.SET({1;2}, {1,0;0,1}, {1,0}, "bad")', "#VALUE!"],
      ["=CONFORMAL.SET({1,2;1,2}, #N/A, 1, 0.5)", "#VALUE!"],
    ]);
    assert.deepEqual(spilled(`=CONFORMAL.SET({1;2;1}, ${halves}, {0.5,0.500009}, 0.5)`), [[true, true]]);
  });

  it("takes the labels as one row, and alpha 0.1 when left out", () => {
    assert.deepEqual(spilled(`=CONFORMAL.SET({1,2,1,2,1}, ${probabilities}, {0.7,0.3}, 0.2)`), [[true, false]]);
    const tenLabels = "{1;2;1;2;1;2;1;2;1;2}";
    const tenRows = "{0.9,0.1;0.2,0.8;0.8,0.2;0.3,0.7;0.7,0.3;0.38,0.62;0.6,0.4;0.1,0.9;0.95,0.05;0.35,0.65}";
    assert.deepEqual(spilled(`=CONFORMAL.SET(${tenLabels}, ${tenRows}, {0.6,0.4})`), [[true, false]]);
    assert.deepEqual(spilled(`=CONFORMAL.SET(${tenLabels}, ${tenRows}, {0.6,0.4}, 0.5)`), [[false, false]]);
  });
});
