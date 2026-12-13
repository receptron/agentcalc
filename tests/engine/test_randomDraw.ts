// RANDOM.DRAW, SOBOL, HALTON and LHS against numpy 2.5.2 and scipy 1.18.1 themselves (see
// tests/tools/generate_random_draw_reference.py for each field and how to regenerate it).
// The draws are numpy's own stream, so a draw taken from the wrong place is far off; each agrees to a few
// ulps, since C's exp, log and sqrt may differ from V8's in the last bit (as simulate's reference allows).
// Sobol's points are whole numbers of 2^-30 and Halton's sums taken in scipy's order, so both are exact.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sobolDirections, SOBOL_DIMENSIONS } from "../../src/engine/functions/qmc-math.ts";
import { NUM_ERROR, VALUE_ERROR, DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { expectAll, formulaValue, spilledBeside } from "./formulaAnswers.ts";

interface DrawCase {
  family: string;
  params: number[];
  seed: number;
  draws: number[];
}
interface PointCase {
  d: number;
  n: number;
  seed?: number;
  points: number[][];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");
const isDrawCase = (value: unknown): value is DrawCase =>
  isObject(value) && typeof Reflect.get(value, "family") === "string" && isNumbers(Reflect.get(value, "params")) && isNumbers(Reflect.get(value, "draws"));
const isPointCase = (value: unknown): value is PointCase =>
  isObject(value) && typeof Reflect.get(value, "d") === "number" && Array.isArray(Reflect.get(value, "points"));

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/random-draw-reference.json", import.meta.url), "utf8"));
const field = (key: string): unknown[] => {
  const value: unknown = isObject(fixture) ? Reflect.get(fixture, key) : undefined;
  assert.ok(Array.isArray(value) && value.length > 0, key);
  return value;
};
const DRAWS = field("draws").filter(isDrawCase);
const [SOBOL, HALTON, LHS] = ["sobol", "halton", "lhs"].map((key) => field(key).filter(isPointCase));
const DIRECTIONS = field("sobol_directions");

const DRAW_CLOSE = 1e-13;

/** The spill of `formula` written in a sheet of its own. */
const spill = (formula: string): unknown[][] => spilledBeside(formula, [[""]]);

describe(`RANDOM.DRAW against numpy's RandomState (${DRAWS.length} cases)`, () => {
  it("draws numpy's values element for element, for every family and seed", () => {
    DRAWS.forEach(({ family, params, seed, draws }) => {
      const drawn = spill(`=RANDOM.DRAW("${family}", {${params.join(", ")}}, ${draws.length}, ${seed})`).map(([value]) => value);
      assert.equal(drawn.length, draws.length);
      draws.forEach((expected, at) => {
        const actual = drawn[at];
        assert.ok(
          typeof actual === "number" && Math.abs(actual - expected) <= DRAW_CLOSE * Math.abs(expected),
          `${family} ${params.join(",")} seed ${seed} #${at}`,
        );
      });
    });
  });

  it("reads params from a range, and the family in any case", () => {
    const fromArray = spill('=RANDOM.DRAW("gamma", {2, 3}, 5, 42)');
    assert.deepEqual(spilledBeside('=RANDOM.DRAW("GAMMA", A1:A2, 5, 42)', [[2], [3]]), fromArray);
  });

  it("holds still without a seed, and differs from cell to cell", () => {
    const formula = '=RANDOM.DRAW("normal", {0, 1}, 3)';
    assert.deepEqual(spill(formula), spill(formula));
    assert.notDeepEqual(spilledBeside(formula, [["", ""]]), spill(formula));
  });

  it("takes simulate's scale 0 for beta: every draw is loc", () => {
    assert.deepEqual(spill('=RANDOM.DRAW("beta", {2, 3, 5, 0}, 2, 42)'), [[5], [5]]);
    assert.equal(formulaValue('=RANDOM.DRAW("beta", {2, 3, 5, -1}, 2, 42)'), NUM_ERROR.code);
  });

  it("refuses what numpy refuses", () => {
    expectAll([
      ['=RANDOM.DRAW("normal", {0, -1}, 3, 1)', NUM_ERROR.code],
      ['=RANDOM.DRAW("triangular", {0, 2, 1}, 3, 1)', NUM_ERROR.code],
      ['=RANDOM.DRAW("triangular", {1, 1, 1}, 3, 1)', NUM_ERROR.code],
      ['=RANDOM.DRAW("beta", {0, 1}, 3, 1)', NUM_ERROR.code],
      ['=RANDOM.DRAW("gamma", {-1, 1}, 3, 1)', NUM_ERROR.code],
      ['=RANDOM.DRAW("lognormal", {0, -0.5}, 3, 1)', NUM_ERROR.code],
      ['=RANDOM.DRAW("normal", {0, 1}, 0, 1)', NUM_ERROR.code],
      ['=RANDOM.DRAW("normal", {0, 1}, 3, -1)', NUM_ERROR.code],
      ['=RANDOM.DRAW("normal", {0, 1}, 3, 4294967296)', NUM_ERROR.code],
      ['=RANDOM.DRAW("normal", {0}, 3, 1)', VALUE_ERROR.code],
      ['=RANDOM.DRAW("normal", {0, 1, 2}, 3, 1)', VALUE_ERROR.code],
      ['=RANDOM.DRAW("cauchy", {0, 1}, 3, 1)', VALUE_ERROR.code],
      ['=RANDOM.DRAW("normal", {0, "x"}, 3, 1)', VALUE_ERROR.code],
      ['=RANDOM.DRAW("normal", {0, 1}, 1/0, 1)', DIV_ZERO_ERROR.code],
    ]);
  });
});

describe("SOBOL and HALTON against scipy.stats.qmc", () => {
  it("builds scipy's direction numbers for every supported dimension", () => {
    assert.deepEqual(sobolDirections(SOBOL_DIMENSIONS), DIRECTIONS);
  });

  it("spills scipy's unscrambled Sobol points exactly", () => {
    SOBOL.forEach(({ d, n, points }) => assert.deepEqual(spill(`=SOBOL(${d}, ${n})`), points, `SOBOL(${d}, ${n})`));
  });

  it("spills scipy's unscrambled Halton points exactly", () => {
    HALTON.forEach(({ d, n, points }) => assert.deepEqual(spill(`=HALTON(${d}, ${n})`), points, `HALTON(${d}, ${n})`));
  });

  it("refuses a dimension beyond the supported ones, and empty or oversized sets", () => {
    expectAll([
      [`=SOBOL(${SOBOL_DIMENSIONS + 1}, 4)`, NUM_ERROR.code],
      ["=SOBOL(0, 4)", NUM_ERROR.code],
      ["=SOBOL(2, 0)", NUM_ERROR.code],
      ["=HALTON(2, 0)", NUM_ERROR.code],
      ["=HALTON(1000, 2000)", NUM_ERROR.code],
    ]);
    assert.equal(formulaValue("=ROWS(SOBOL(3, 5))"), 5);
  });
});

describe("LHS", () => {
  it("is the stated RandomState recipe exactly", () => {
    LHS.forEach(({ d, n, seed, points }) => assert.deepEqual(spill(`=LHS(${d}, ${n}, ${seed})`), points, `LHS(${d}, ${n}, ${seed})`));
  });

  it("puts exactly one point in each slice of every dimension", () => {
    [1, 9, 123].forEach((seed) => {
      const points = spill(`=LHS(4, 25, ${seed})`);
      [0, 1, 2, 3].forEach((dimension) => {
        const slices = points.map((point) => Math.floor(Number(point[dimension]) * 25)).toSorted((a, b) => a - b);
        assert.deepEqual(
          slices,
          Array.from({ length: 25 }, (_, slice) => slice),
          `seed ${seed} dimension ${dimension}`,
        );
      });
    });
  });
});
