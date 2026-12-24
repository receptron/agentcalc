/**
 * TAYLOR of a constant power a(x)^r whose start's power a₀^r rounds to 0, where the plain recurrence made every
 * coefficient a multiple of that 0 and answered 0 throughout (#584). Values from
 * tests/tools/generate_taylor_power_underflow_reference.py (mpmath). Rerun the generated check with
 * TAYLOR_POWER_UNDERFLOW_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { powerSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { exactPowerSeries } from "../../src/engine/functions/exact-power-series-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_POWER_UNDERFLOW_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
// The exact route rounds each coefficient once, as mpmath's values are.
const RELATIVE_TOLERANCE = 2 ** -44;
// A coefficient below the normal doubles is rounded onto the subnormal grid, whose step is the smallest double.
const SUBNORMAL_STEP = 2 ** -1074;
const LONGEST = 6;
const EXPONENTS = [2, 3, 5, 2.5, -2, -3];
// a = 2^e·b(2^t·x), so p_k = 2^(e·r + t·k)·(b^r)_k. e·r is drawn from BELOW_DOUBLES up by up to SPREAD bits below 1, so
// p_0 rounds to 0; t then brings the last coefficient's 2^(e·r + t·k) back to within KEPT bits of 1, and keeps every
// a_k = 2^(e + t·k)·b_k within KEPT bits too.
const BELOW_DOUBLES = 1100;
const SPREAD = 100;
const KEPT = 900;

const REFERENCE: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,x^2),1E-200,2)", [0, 2e-200, 1]],
  ["=TAYLOR(LAMBDA(x,1+1.5E308*x^2),1E-200,2)", [1, 3e108, 1.5e308]],
  ["=TAYLOR(LAMBDA(x,x^2.5),1E-200,3)", [0, 2.5e-300, 1.875e-100, 3.125e99]],
  ["=TAYLOR(LAMBDA(x,(0.5+1E300*x)^1100),0,2)", [0, 1.61967340238503e-28, 1.780021069221148e275]],
  ["=TAYLOR(LAMBDA(x,(1E-170+x)^3),0,3)", [0, 0, 2.9999999999999998e-170, 1]],
  ["=TAYLOR(LAMBDA(x,x^-2),1E200,2)", [0, -0, 0]],
  ["=TAYLOR(LAMBDA(x,(1E290+1.7E308*x)^-1.12),0,1)", [0, -3.0176366384457453e-307]],
];

const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");
const isClose = (value: number, reference: number): boolean => Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference) + SUBNORMAL_STEP;

describe("TAYLOR of a constant power whose start's power rounds to 0 (#584)", () => {
  REFERENCE.forEach(([formula, expected]) => {
    it(formula, () => {
      const answer = spilledColumnBeside(formula, [[0]]);
      assert.ok(isNumbers(answer) && answer.length === expected.length, `${formula}: ${JSON.stringify(answer)}`);
      answer.forEach((value, k) => assert.ok(isClose(value, expected[k] ?? Number.NaN), `${formula} at k = ${k}: ${value}, mpmath ${expected[k]}`));
    });
  });

  it("answers the same as the product it stands for", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,x^2),1E-200,2)", [[0]]), spilledColumnBeside("=TAYLOR(LAMBDA(x,x*x),1E-200,2)", [[0]]));
  });

  it("answers 0 throughout, without working it, where no coefficient can reach the doubles", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(0.5+x)^1E300),0,2)", [[0]]), [0, 0, 0]);
    assert.deepEqual(powerSeries([0.9999999999999999, 1, 0], 1e20), [0, 0, 0]);
  });

  // The plain recurrence's weight times a slope overflows before it meets p₀ = 0, which answered NaN there.
  it("answers 0 throughout, not #NUM!, where a plain weight would overflow beside a lost start", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(0.5+1E300*x)^1E300),0,2)", [[0]]), [0, 0, 0]);
    assert.deepEqual(powerSeries([0.5, 1e300, 0], 1e300), [0, 0, 0]);
    assert.deepEqual(powerSeries([0.5, 0, 0], Number.MAX_VALUE), [0, 0, 0]);
  });

  // 2·2^-600·2^-475 is the smallest double exactly; with 2^-476 it is half of it, a tie that rounds to even 0.
  it("answers the smallest double where it is exact, and 0 at the tie below it", () => {
    assert.deepEqual(powerSeries([2 ** -600, 2 ** -475], 2), [0, Number.MIN_VALUE]);
    assert.deepEqual(powerSeries([2 ** -600, 2 ** -476], 2), [0, 0]);
  });
});

const signed = (random: Random): number => (random() < 1 / 2 ? -1 : 1) * (1 / 2 + (random() * 3) / 2);
const baseOf = (random: Random, length: number): number[] => Array.from({ length }, (_, k) => (k === 0 ? Math.abs(signed(random)) : signed(random)));

/** e and t for exponent r over `length` coefficients, as above; e even, so e·r is whole for a half-integer r. */
function shiftsOf(random: Random, r: number, length: number): { e: number; t: number } {
  const half = Math.ceil((BELOW_DOUBLES + random() * SPREAD) / Math.abs(r) / 2);
  const e = -2 * half * Math.sign(r);
  const last = length - 1;
  const [lowest, highest] = [-e * r - KEPT, KEPT - e];
  return { e, t: Math.round((lowest + random() * (highest - lowest)) / last) };
}

describe("TAYLOR's power below the doubles against the same base scaled into them", () => {
  it(`answers 2^(e·r + t·k) times b^r's exactly rounded coefficients for a = 2^e·b(2^t·x) (seed ${SEED})`, () =>
    forTrials(SEED, TRIALS, (random) => {
      const r = pick(random, EXPONENTS);
      const base = baseOf(random, 2 + Math.floor(random() * (LONGEST - 1)));
      const { e, t } = shiftsOf(random, r, base.length);
      const answer = powerSeries(
        base.map((value, k) => timesPowerOfTwo(value, e + t * k)),
        r,
      );
      const scaledPower = exactPowerSeries(base, r);
      const label = `seed ${SEED}: ${JSON.stringify(base)}^${r}, e ${e}, t ${t}`;
      assert.ok(answer !== null && answer[0] === 0, label);
      scaledPower.forEach((value, k) => {
        const expected = timesPowerOfTwo(value, e * r + t * k);
        assert.ok(isClose(answer[k] ?? Number.NaN, expected), `${label} at k = ${k}: ${answer[k]}, scaled ${expected}`);
      });
    }));
});
