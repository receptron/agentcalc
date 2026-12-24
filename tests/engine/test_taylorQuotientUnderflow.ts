/**
 * TAYLOR's division where a coefficient of the numerator or the divisor reads 0 or below the normal doubles because it
 * underflowed: the plain recurrence takes it as exact, and a small b₀ lifts what it lost into normal coefficients. Such a
 * quotient is #NUM! where the loss could move a normal coefficient past 2^-40 of itself; a true 0 beside an ordinary b₀
 * moves nothing and stands. Rerun with TAYLOR_QUOTIENT_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keepsUnderflowedDigits } from "../../src/engine/functions/taylor-quotient-underflow.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_QUOTIENT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2_000;
const LONGEST = 6;
const SMALLEST_NORMAL = 2 ** -1022;
// What the check assumes a coefficient below the normal doubles may have lost.
const LOSS = 2 ** -1069;
const LIMIT = 2 ** -40;
// The plain recurrence adds no cancellation on these all-positive series, only a few roundings a step.
const ROUNDING = 2 ** -45;
const DEEPEST_DIVISOR = 1000;
const ZERO_SHARE = 1 / 3;

// x·x at 1E-200 keeps 0 for its constant 1E-400; 1E-20/(x·x) at 1E-160 divides by a constant that kept few digits.
const REFUSED = [
  "=TAYLOR(LAMBDA(x,x*x/x),1E-200,2)",
  "=TAYLOR(LAMBDA(x,x^2/x),1E-200,2)",
  "=TAYLOR(LAMBDA(x,x*x/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,(x*x)/(x+x^2)),1E-200,2)",
  "=TAYLOR(LAMBDA(x,1E-20/(x*x)),1E-160,2)",
];

const KEPT: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,x/x),1E-200,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,x^3/(0.5+x)),0,5)", [0, 0, 0, 2, -4, 8]],
  ["=TAYLOR(LAMBDA(x,1/(1+1E10*x^2)),0,9)", [1, 0, -1e10, 0, 1e20, 0, -1e30, 0, 1e40, 0]],
  ["=TAYLOR(LAMBDA(x,(x*x)/(1+x)),1E-200,1)", [0, 2e-200]],
];

describe("TAYLOR's division of a coefficient lost to underflow", () => {
  REFUSED.forEach((formula) => {
    it(`refuses ${formula}`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]));
  });

  KEPT.forEach(([formula, expected]) => {
    it(`keeps ${formula}`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), expected));
  });
});

/** The plain recurrence q_k = (a_k − Σ_{j≥1} b_j q_{k−j}) / b₀. */
const quotientOf = (a: readonly number[], b: readonly number[]): number[] =>
  a.reduce<number[]>((q, ak, k) => {
    const rest = q.reduce((total, qi, i) => total + (b[k - i] ?? 0) * qi, 0);
    q.push((ak - rest) / (b[0] ?? 0));
    return q;
  }, []);

/** A positive coefficient over many decades, or a 0. */
const coefficient = (random: Random): number => (random() < ZERO_SHARE ? 0 : (1 + random()) * 2 ** Math.floor((random() * 2 - 1) * DEEPEST_DIVISOR));

const lostOf = (value: number, random: Random): number => (value < SMALLEST_NORMAL && random() < 1 / 2 ? value + LOSS : value);

/** One generated quotient: whether the check kept it; where it did, a loss within the bound must move no normal
 *  coefficient past the limit. a ≥ 0, b₀ > 0 and b_j ≤ 0 make every term positive, so rounding stays a few ulps. */
function keptTrial(random: Random): boolean {
  const length = 2 + Math.floor(random() * (LONGEST - 1));
  const a = Array.from({ length }, () => coefficient(random));
  const b = Array.from({ length }, (_, j) => (j === 0 ? (1 + random()) * 2 ** -Math.floor(random() * DEEPEST_DIVISOR) : -coefficient(random)));
  const q = quotientOf(a, b);
  if (!q.every(Number.isFinite) || !keepsUnderflowedDigits(a, b, q)) return false;
  const moved = quotientOf(
    a.map((value) => lostOf(value, random)),
    b.map((value) => -lostOf(-value, random)),
  );
  const label = `seed ${SEED}: ${JSON.stringify([a, b])}`;
  q.forEach((value, k) =>
    assert.ok(value < SMALLEST_NORMAL || Math.abs((moved[k] ?? Number.NaN) - value) <= (LIMIT + ROUNDING) * value, `${label} at k = ${k}`),
  );
  return true;
}

describe("keepsUnderflowedDigits on generated series", () => {
  it(`where it keeps a quotient, a loss within the bound moves no normal coefficient past the limit (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const kept = Array.from({ length: TRIALS }, () => keptTrial(random)).filter(Boolean).length;
    assert.ok(kept > TRIALS / 4, `seed ${SEED}: kept ${kept} of ${TRIALS}`);
  });

  it("refuses where b₀ is small and a numerator coefficient reads 0", () => {
    const [a, b] = [
      [0, 2e-200, 1],
      [1e-200, 1, 0],
    ];
    assert.equal(keepsUnderflowedDigits(a, b, quotientOf(a, b)), false);
  });

  it("refuses a divisor whose start is below the normal doubles by more than half itself", () => {
    assert.equal(keepsUnderflowedDigits([1, 0], [LOSS, 1], [1 / LOSS, 0]), false);
  });

  it("keeps a series with no coefficient below the normal doubles whatever b₀", () => {
    const [a, b] = [
      [1, 2, 3],
      [1e-100, 1, 1],
    ];
    assert.equal(keepsUnderflowedDigits(a, b, quotientOf(a, b)), true);
  });
});
