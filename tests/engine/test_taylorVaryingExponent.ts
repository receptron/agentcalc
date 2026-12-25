/**
 * TAYLOR of a power whose exponent's series looks constant to the order kept but varies past it, such as (−1)^(x³) at 0
 * to order 2. The power recurrence fits only where base^exponent is analytic whatever the exponent does: an exponent
 * constant near x0 (an IF by the arm it picks, a SIGN), a base above 0 at x0, or a constant base that evaluates to 0.
 * Otherwise a base below 0 has no real value on a side of x0, and a varying base meeting 0 there changes sign or, touching
 * 0, carries a logarithmic term; the answer is #NUM!, as at an order that sees the exponent vary. Rerun with
 * TAYLOR_VARYING_EXPONENT_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { power, type PowerSteadiness } from "../../src/engine/functions/taylor-rules.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_VARYING_EXPONENT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2_000;
const LONGEST = 6;
const BASE_STARTS = [-2, -0.5, 0, 0.5, 2];
const EXPONENT_STARTS = [-1, 0, 0.5, 1, 2, 3];
const STEADINESS: PowerSteadiness[] = [false, true].flatMap((base) => [false, true].map((exponent) => ({ base, exponent })));

// No real value on a side of x0, which the order asked does not see.
const REFUSED = [
  "=TAYLOR(LAMBDA(x,(-1)^(x^3)),0,2)",
  "=TAYLOR(LAMBDA(x,POWER(-1,x^3)),0,2)",
  "=TAYLOR(LAMBDA(x,(-1)^(x^3)),0,3)",
  "=TAYLOR(LAMBDA(x,(-1)^(x^3)),0,1)",
  "=TAYLOR(LAMBDA(x,(-2+x)^(2+x^3)),0,2)",
  "=TAYLOR(LAMBDA(x,(-1)^((0.5+1E300*x)^1E300)),0,2)",
  "=TAYLOR(LAMBDA(x,x^(2+x^3)),0,2)",
  "=TAYLOR(LAMBDA(x,POWER(x,2+x^3)),0,2)",
  "=TAYLOR(LAMBDA(x,SIN(x)^(2+x^3)),0,2)",
  "=TAYLOR(LAMBDA(x,1+POWER(-1,x^3)),0,2)",
  "=TAYLOR(LAMBDA(x,SIN((-1)^(x^3))),0,2)",
  "=TAYLOR(LAMBDA(x,(-1)^IF(x>5,2,x^3)),0,2)",
  "=TAYLOR(LAMBDA(x,(-1)^(IF(x+1,x^3,3)+2)),0,2)",
];

// IF conditions and comparisons keep the stricter steadiness: a SIGN beside them is not taken as constant there.
const STEADY_ONLY = ["=TAYLOR(LAMBDA(x,IF(SIGN(1+x)-1,1,2)),0,2)", "=TAYLOR(LAMBDA(x,SIGN(1+x)=1),0,2)"];

// The engine cannot establish these exponents or bases constant near x0, as it cannot for an IF's condition.
const REFUSED_UNPROVEN = ["=TAYLOR(LAMBDA(x,(-2+x)^(1+0*x)),0,2)", "=TAYLOR(LAMBDA(x,(x-x)^(2+x^3)),0,2)"];

const KEPT: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,(-1)^3),0,2)", [-1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(-2+x)^3),0,2)", [-8, 12, -6]],
  ["=TAYLOR(LAMBDA(x,POWER(-2+x,3)),0,2)", [-8, 12, -6]],
  ["=TAYLOR(LAMBDA(x,(-1)^IF(x>5,1,2)),0,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(-1)^(x>5)),0,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,2^(x^3)),0,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(1+x)^(2+x^3)),0,2)", [1, 2, 1]],
  ["=TAYLOR(LAMBDA(x,0^(2+x^3)),0,2)", [0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(x-1)^(2+(x-2)^3)),2,2)", [1, 2, 1]],
  ["=TAYLOR(LAMBDA(x,(-1)^IF(x>5,x,2)),0,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(-1)^IF(x+1,2,3)),0,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(-1)^(IF(x+1,2,x)+1)),0,2)", [-1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(-1)^IF(x>5,x)),0,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(-1)^SIGN(1+x)),0,2)", [-1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,POWER(IF(1,0,x),2+x^3)),0,2)", [0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,IF(1>0,x,(-1)^(x^3))),0,2)", [0, 1, 0]],
];

describe("TAYLOR of a power whose exponent varies past the order kept", () => {
  REFUSED.forEach((formula) => {
    it(`refuses ${formula}`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]));
  });

  STEADY_ONLY.forEach((formula) => {
    it(`refuses ${formula}, a power's rule only`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]));
  });

  REFUSED_UNPROVEN.forEach((formula) => {
    it(`refuses ${formula}, not proven constant`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]));
  });

  KEPT.forEach(([formula, expected]) => {
    it(`keeps ${formula}`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), expected));
  });
});

const tailOf = (random: Random, length: number, varying: boolean): number[] =>
  Array.from({ length: length - 1 }, () => (varying && random() < 1 / 2 ? (random() - 1 / 2) * 4 : 0));

/** Whether the power is analytic whatever an exponent whose series looks constant does past the order kept. */
const holds = (base0: number, { base, exponent }: PowerSteadiness): boolean => exponent || base0 > 0 || (base && base0 === 0);

describe("power's steadiness on generated series", () => {
  it(`only refuses, and only an unsteady exponent's power of a base at or below 0 (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const length = 1 + Math.floor(random() * LONGEST);
      const base = [pick(random, BASE_STARTS), ...tailOf(random, length, random() < 1 / 2)];
      const exponent = [pick(random, EXPONENT_STARTS), ...tailOf(random, length, random() < 1 / 4)];
      const looksConstant = exponent.every((value, k) => k === 0 || value === 0);
      const steady = power(base, exponent, { base: true, exponent: true });
      STEADINESS.forEach((steadiness) => {
        const label = `seed ${SEED}: ${JSON.stringify([base, exponent, steadiness])}`;
        const answer = power(base, exponent, steadiness);
        const refused = looksConstant && !holds(base[0] ?? 0, steadiness);
        assert.deepEqual(answer, refused ? NUM_ERROR : steady, label);
        if (refused && length > 1) assert.equal(power(base, [...exponent.slice(0, -1), 1], steadiness), NUM_ERROR, `${label}, varying`);
      });
    });
  });
});
