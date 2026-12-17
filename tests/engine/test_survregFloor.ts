// The rounding floor against a line whose small slope carries the largest slope's rounding to a row far along it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { ALONE } from "./survregAnswers.ts";
import { termMagnitudes } from "../../src/engine/functions/survreg-scaling.ts";

const DISTRIBUTIONS = ["weibull", "lognormal", "loglogistic"];
// Every subject on log T = x₁·log 2, with a censored subject at x₂ = 100: the likelihood grows without bound as σ → 0.
const ORDERS = ["{1;2;4;8;1},{1;1;1;1;0},{0,0;1,0;2,0;3,1;0,100}", "{2;1;4;8;1},{1;1;1;1;0},{1,0;0,0;2,0;3,1;0,100}"];

describe("the floor scales with the largest slope times each row's distance along every column", () => {
  it("answers #NUM! for an exact line in either row order, for every law", () => {
    DISTRIBUTIONS.forEach((distribution) =>
      ORDERS.forEach((arrays) => assert.deepEqual(spilledBeside(`=SURVREG(${arrays},"${distribution}")`, ALONE), [["#NUM!"]], `${distribution} ${arrays}`)),
    );
  });

  it("takes the largest slope's size for a column whose own slope is small", () => {
    const line = { slopes: [0.5, 1e-17], level: 2 };
    assert.deepEqual(
      termMagnitudes(
        [
          [1, 0],
          [0, 400],
        ],
        [1, 3],
        line,
      ),
      [2, 200],
    );
  });

  it("keeps |y| or the level where they are larger", () => {
    const line = { slopes: [0.5], level: -3 };
    assert.deepEqual(termMagnitudes([[2, 4]], [7, 1], line), [7, 3]);
    assert.deepEqual(termMagnitudes([], [1], { slopes: [], level: 0 }), [1]);
  });
});
