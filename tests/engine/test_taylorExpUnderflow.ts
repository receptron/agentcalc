/**
 * TAYLOR of EXP(a) whose start e^(a₀) falls below the normal doubles, where the plain recurrence multiplied every
 * coefficient by a start that kept few digits or none and answered a wrong 0 or a wrong subnormal (#582). Values from
 * tests/tools/generate_taylor_exp_underflow_reference.py (mpmath). Rerun the generated check with
 * TAYLOR_EXP_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expSeries, underflowedExpSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_EXP_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
// The scaled route takes a coefficient only within this share of itself, plus, below the normal doubles, one step of the
// subnormal grid, the smallest double: rounding an estimate within that share onto the grid can pass a half step.
const RELATIVE_TOLERANCE = 2 ** -40;
const SUBNORMAL_STEP = 2 ** -1074;
const LONGEST = 6;
// Powers of two the start sits below 1: past the normal doubles' smallest exponent, and up to where a slope of 2^1000
// still brings a coefficient back.
const FIRST_SHIFT = 1023;
const SHIFTS = 900;
const LARGEST_SLOPE_EXPONENT = 1000;

const REFERENCE: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,EXP(-750+1E308*x)),0,1)", [0, 1.9016849634750064e-18]],
  ["=TAYLOR(LAMBDA(x,EXP(-710+1E308*x^2)),0,2)", [4.47628622567513e-309, 0, 0.447628622567513]],
  ["=TAYLOR(LAMBDA(x,EXP(-745+700*x)),0,3)", [5e-324, 1.976e-321, 6.91475e-319, 1.61344385e-316]],
  ["=TAYLOR(LAMBDA(x,EXP(-720+x)),0,3)", [2.0322308024e-313, 2.0322308024e-313, 1.01611540123e-313, 3.3870513376e-314]],
  ["=TAYLOR(LAMBDA(x,EXP(-800+1E300*x+1E300*x^2)),0,2)", [0, 3.667874584177687e-48, 1.8339372920888438e252]],
  ["=TAYLOR(LAMBDA(x,EXP(-800+x)),0,2)", [0, 0, 0]],
];

const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");
const isClose = (value: number, reference: number): boolean => Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference) + SUBNORMAL_STEP;

function checkReference(formula: string, expected: readonly number[]): void {
  const answer = spilledColumnBeside(formula, [[0]]);
  assert.ok(isNumbers(answer) && answer.length === expected.length, `${formula}: ${JSON.stringify(answer)}`);
  answer.forEach((value, k) => assert.ok(isClose(value, expected[k] ?? Number.NaN), `${formula} at k = ${k}: ${value}, mpmath ${expected[k]}`));
}

describe("TAYLOR of EXP whose start is below the normal doubles (#582)", () => {
  REFERENCE.forEach(([formula, expected]) => {
    it(formula, () => checkReference(formula, expected));
  });

  it("answers 0 only for a coefficient itself below the doubles", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,EXP(-800+x)),0,2)", [[0]]), [0, 0, 0]);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,EXP(-750+1E308*x)),0,1)", [[0]])[0], 0);
  });

  // mpmath puts x's coefficient a ten-quadrillionth of a step past the half step between 2 and 3 steps of the grid.
  it("answers a subnormal coefficient within one step of the grid", () =>
    checkReference("=TAYLOR(LAMBDA(x,EXP(-745+4.37636648509868*x)),0,1)", [5e-324, 1.5e-323]));

  // e^(a₀)·a₁³/6 is past the largest double's rounding midpoint, though within the limit of MAX_VALUE.
  it("leaves a coefficient past the largest double to the plain recurrence's #NUM!", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,EXP(-718.1+9.25929857020101E206*x)),0,3)", [[0]]), ["#NUM!"]);
  });

  // e^(−2000000) is past what the exact reduction holds, so its scaled start would read as an exact 0; e^(−700) is
  // normal, so the overflowing x² is left to the plain recurrence's recovery, which its subnormal x declines.
  ["=TAYLOR(LAMBDA(x,EXP(-2000000+1E308*x^2)),0,2)", "=TAYLOR(LAMBDA(x,EXP(-700+1E-10*x+1E308*x^2)),0,2)"].forEach((formula) => {
    it(`leaves ${formula} to the plain recurrence's #NUM!`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]));
  });

  // Each would answer 0, 1.9016849634750064E−18 on the scaled route: a parameter named EXP shadows it, a nonzero centre
  // shifts the series with a rounding, and two terms of one degree sum with one.
  ["=TAYLOR(LAMBDA(EXP,EXP(-750+1E308*EXP)),0,1)", "=TAYLOR(LAMBDA(x,EXP(-750+1E308*x)),1E-320,1)", "=TAYLOR(LAMBDA(x,EXP(-750+1E308*x+1E292*x)),0,1)"].forEach(
    (formula) => {
      it(`leaves ${formula} to the plain recurrence`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), [0, 0]));
    },
  );

  // A later step reads the plain series; its lost start, which the division would lift, is refused there (#737).
  it("refuses EXP that a later step lifts", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,EXP(-750+1E308*x)/1E-300),0,1)", [[0]]), ["#NUM!"]);
  });

  // The bound of x²'s exact 0 is not small beside it, so the route vouches for no series holding it.
  it("leaves a series to the plain recurrence where a coefficient's terms cancel exactly", () => {
    const slope = 2 ** 100;
    assert.equal(underflowedExpSeries([-750, slope, -(slope * slope) / 2]), null);
    assert.ok(underflowedExpSeries([-750, slope, 0]) !== null);
  });
});

const slopeOf = (random: Random): number => (random() < 1 / 2 ? -1 : 1) * (1 / 2 + random()) * 2 ** Math.floor(random() * LARGEST_SLOPE_EXPONENT);

describe("TAYLOR of EXP below the normal doubles against the same series shifted into them", () => {
  it(`answers e^(−q·ln 2) times the shifted series' coefficients (seed ${SEED})`, () => {
    let answered = 0;
    forTrials(SEED, TRIALS, (random) => {
      const q = FIRST_SHIFT + Math.floor(random() * SHIFTS);
      const length = 2 + Math.floor(random() * (LONGEST - 1));
      const later = Array.from({ length: length - 1 }, (_, k) => (k === 0 ? slopeOf(random) : (random() - 1 / 2) * 4));
      const start = random() * 2 - 1 - q * Math.LN2;
      const shifted = expSeries([start + q * Math.LN2, ...later]);
      const answer = underflowedExpSeries([start, ...later]);
      if (answer === null) return;
      answered += 1;
      const label = `seed ${SEED}: ${JSON.stringify([start, ...later])}`;
      shifted.forEach((value, k) => {
        if (!Number.isFinite(value)) return;
        const expected = timesPowerOfTwo(value, -q);
        assert.ok(
          Math.abs((answer[k] ?? Number.NaN) - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) + SUBNORMAL_STEP,
          `${label} at k = ${k}: ${answer[k]}, shifted ${expected}`,
        );
      });
    });
    // A trial the route does not vouch for checks nothing, so most must be answered.
    assert.ok(answered > TRIALS / 2, `seed ${SEED}: ${answered} of ${TRIALS} answered`);
  });
});
