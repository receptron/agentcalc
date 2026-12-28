/**
 * TAYLOR of f(x)^g(x) whose start f₀^g₀ falls below the normal doubles, where the plain route, EXP(g·LN f), multiplied
 * every coefficient by a start that kept few digits or none and answered wrong zeros (#582). Values from
 * tests/tools/generate_taylor_variable_power_reference.py's UNDERFLOW_CASES (mpmath). Rerun the generated check with
 * TAYLOR_POWER_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { underflowedVariablePower } from "../../src/engine/functions/taylor-variable-power-math.ts";
import { expSeries, lnSeries, multiplySeries, scaleSeries, subtractSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { exact, scaledPart } from "../../src/engine/functions/rangeKeptRecurrence.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_POWER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
// The scaled route takes a coefficient only within this share of itself, plus, below the normal doubles, one step of the
// subnormal grid: rounding an estimate within that share onto the grid can pass a half step.
const RELATIVE_TOLERANCE = 2 ** -40;
// The shifted series is worked on the plain route, which rounds every step and cancels to the size of the series.
const ROUTE_TOLERANCE = 2 ** -36;
const SUBNORMAL_STEP = 2 ** -1074;
const LONGEST = 6;
// Powers of two the base starts below its unshifted series: m times the first leaves the normal doubles' smallest
// exponent, and SHIFTS more stop short of where the shifted answer falls below the subnormal grid and checks nothing.
const SMALLEST_NORMAL_EXPONENT = 1022;
const SHIFTS = 24;
// Starts the base power takes as a product, and ones it takes by Miller's recurrence; each times an even shift is whole.
const START_POWERS = [2, 2.5, 3];

const REFERENCE: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,(1E-200+x)^(2+x)),0,1)", [0, 2e-200]],
  ["=TAYLOR(LAMBDA(x,POWER(1E-200+x,2+x)),0,1)", [0, 2e-200]],
  ["=TAYLOR(LAMBDA(x,(1E-200+x)^(2+x)),0,3)", [0, 2e-200, 1, -459.01701859880916]],
  // The plain route's slope here is finite but off in its fifth digit.
  ["=TAYLOR(LAMBDA(x,(1E-160+x)^(2+x)),0,1)", [1e-320, 2e-160]],
  ["=TAYLOR(LAMBDA(x,(1E-160+x)^(2+x)),0,2)", [1e-320, 2e-160, 1]],
  ["=TAYLOR(LAMBDA(x,(1E-310+x)^(1+x)),0,2)", [1e-310, 1, -712.8013788281542]],
  ["=TAYLOR(LAMBDA(x,(1E-170-1E138*x)^(2+4E305*x)),0,1)", [0, -3.565757863235951e-32]],
  ["=TAYLOR(LAMBDA(x,(3E-155+2E-160*x)^(2+0.5*x)),0,2)", [9e-310, -1.6011092270643401e-307, 1.4241948652947566e-305]],
  // An exponent starting at a fraction or past 2 (#702): the base power by Miller's recurrence from a bounded start.
  ["=TAYLOR(LAMBDA(x,(1E-200+x)^(2.5+x)),0,1)", [0, 2.5e-300]],
  ["=TAYLOR(LAMBDA(x,(1E-200+x)^(3+x)),0,2)", [0, 0, 3e-200]],
  ["=TAYLOR(LAMBDA(x,(1E-120+x)^(3.25-x)),0,4)", [0, 3.25e-270, 3.65625e-150, 1.5234375e-30, 9.521484375e88]],
  ["=TAYLOR(LAMBDA(x,(1E200+x)^(-2+1E200*x)),0,1)", [0, 4.6051701859880914e-198]],
  ["=TAYLOR(LAMBDA(x,(1E200+x)^(-2.5+1E200*x)),0,1)", [0, 4.605170185988092e-298]],
];

const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");
const isClose = (value: number, reference: number): boolean => Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference) + SUBNORMAL_STEP;

function checkReference(formula: string, expected: readonly number[]): void {
  const answer = spilledColumnBeside(formula, [[0]]);
  assert.ok(isNumbers(answer) && answer.length === expected.length, `${formula}: ${JSON.stringify(answer)}`);
  answer.forEach((value, k) => assert.ok(isClose(value, expected[k] ?? Number.NaN), `${formula} at k = ${k}: ${value}, mpmath ${expected[k]}`));
}

describe("TAYLOR of a variable power whose start is below the normal doubles (#582)", () => {
  REFERENCE.forEach(([formula, expected]) => {
    it(formula, () => checkReference(formula, expected));
  });

  // A power another rule reads keeps the plain route's zeros, and a division that would lift them is refused (#737).
  it("refuses a later division's lift of the plain route's zeros", () =>
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E-200+x)^(2+x)/1E-300),0,1)", [[0]]), ["#NUM!"]));

  // Each keeps the plain route's zeros: a nonzero centre, which shifts the series with a rounding; a base a rounded
  // quotient formed; a parameter spelled POWER.
  [
    "=TAYLOR(LAMBDA(x,(1E-200+x)^(2+x)),1E-300,1)",
    "=TAYLOR(LAMBDA(x,(1E-200+x/1.1)^(2+x)),0,1)",
    "=TAYLOR(LAMBDA(power,POWER(1E-200+power,2+power)),0,1)",
  ].forEach((formula) => {
    it(`leaves ${formula} to the plain route`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), [0, 0]));
  });

  it("declines a start in the normal doubles, which the plain route keeps", () => {
    assert.equal(underflowedVariablePower([1e-100, 1], [2, 1]), null);
    assert.equal(underflowedVariablePower([0.5, 1], [1, 1]), null);
    assert.equal(underflowedVariablePower([2 ** -511, 1], [2, 1]), null);
  });

  it("declines a base not above 0 and a start whose power of two the bounded route does not carry", () => {
    assert.equal(underflowedVariablePower([-1e-200, 1], [2.5, 1]), null);
    assert.equal(underflowedVariablePower([1e-200, 1], [1e300, 1]), null);
  });

  // 1.5^−1900's exponential, e^(−1900·ln 1.5), is itself below the doubles, so its bound would vouch for an exact 0.
  it("declines a start whose exponential is no normal double, leaving the plain #NUM!", () => {
    assert.equal(underflowedVariablePower([1.5, 1e308, 0, 0], [-1900, 1, 0, 0]), null);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(1.5+1E308*x)^(-1900+x)),0,3)", [[0]]), ["#NUM!"]);
  });

  // The first's slope cancels on the route, so its bound does not vouch for it; the second's x² is past the largest double.
  it("declines a series the route cannot vouch for or that leaves the doubles", () => {
    assert.equal(underflowedVariablePower([1e-310, 7.13801378828152e-307], [1, 10]), null);
    assert.equal(underflowedVariablePower([1e-200, 1e200, 0], [2, 1, 0]), null);
  });

  it("takes no coefficient from a position the recurrence does not reach", () => {
    assert.equal(
      scaledPart(1, () => ({ products: [[exact(1)]], divisors: [] }), [1]),
      null,
    );
  });
});

const laterOf = (random: Random, length: number): number[] => Array.from({ length: length - 1 }, () => (random() < 1 / 2 ? -1 : 1) * (1 / 8 + random()));

describe("TAYLOR's variable power below the normal doubles against the same base shifted into them", () => {
  it(`answers 2^(−m·q)·EXP(g·LN u − q·ln 2·(g − m)) for the base 2^(−q)·u, m = g₀ (seed ${SEED})`, () => {
    const counted = { shown: 0, answered: 0 };
    forTrials(SEED, TRIALS, (random) => {
      const startPower = pick(random, START_POWERS);
      const q = 2 * Math.ceil(SMALLEST_NORMAL_EXPONENT / startPower / 2) + 2 * Math.floor((random() * SHIFTS) / 2);
      const length = 2 + Math.floor(random() * (LONGEST - 1));
      const unshifted = [1 / 2 + random(), ...laterOf(random, length)];
      const exponent = [startPower, ...laterOf(random, length)];
      const answer = underflowedVariablePower(
        unshifted.map((value) => timesPowerOfTwo(value, -q)),
        exponent,
      );
      const shiftedExponent = scaleSeries(subtractSeries(exponent, [startPower]), q * Math.LN2);
      const inside = expSeries(subtractSeries(multiplySeries(exponent, lnSeries(unshifted) ?? []), shiftedExponent));
      const size = Math.max(...inside.map(Math.abs));
      const shown = inside.some((value) => timesPowerOfTwo(value, -startPower * q) !== 0);
      counted.shown += shown ? 1 : 0;
      if (answer === null) return;
      counted.answered += shown ? 1 : 0;
      inside.forEach((value, k) => {
        const expected = timesPowerOfTwo(value, -startPower * q);
        const allowed = timesPowerOfTwo(ROUTE_TOLERANCE * size, -startPower * q) + SUBNORMAL_STEP;
        assert.ok(
          Math.abs((answer[k] ?? Number.NaN) - expected) <= allowed,
          `seed ${SEED}: ${JSON.stringify([unshifted, exponent, q])} at k = ${k}: ${answer[k]}, shifted ${expected}`,
        );
      });
    });
    // A trial whose shifted answer is all zeros, or that the route does not vouch for, checks nothing.
    assert.ok(counted.shown > TRIALS / 2 && counted.answered > counted.shown / 2, `seed ${SEED}: ${JSON.stringify(counted)} of ${TRIALS}`);
  });
});
