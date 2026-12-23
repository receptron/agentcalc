/**
 * TAYLOR of TAN, COT, SEC and CSC where the sine and cosine recurrence passes the largest double though the coefficient
 * does not. As TAYLOR's whole answer, of an exact polynomial at 0, the coefficients are then worked exactly from the
 * worksheet's rounded start and answered only where the start's rounding leaves each within 2^-40 of itself. Values
 * from tests/tools/generate_taylor_tangent_reference.py (mpmath, 120 digits, through sine and cosine).
 * Rerun the generated part with TAYLOR_TANGENT_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { companionSeries, riccatiSeries, roundedStart, roundedTail } from "../../src/engine/functions/exact-tangent-series-math.ts";
import { exactFraction, type Fraction } from "../../src/engine/functions/rational-math.ts";
import { add, fraction, multiply } from "../../src/engine/functions/rational-polynomial-math.ts";
import { nearestDouble } from "./exactRational.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_TANGENT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// The start is rounded, so a coefficient is a few of its roundings from mpmath's for each order it passes through.
const ROUNDINGS_PER_ORDER = 8;

const REFERENCE: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,TAN(1E308*x^2)),0,3)", [0.0, 0.0, 1e308, 0.0]],
  ["=TAYLOR(LAMBDA(x,TAN(1E308*x^2)),0,2)", [0.0, 0.0, 1e308]],
  ["=TAYLOR(LAMBDA(x,COT(1+1E308*x^2)),0,3)", [0.6420926159343308, 0.0, -1.4122829274373919e308, 0.0]],
  ["=TAYLOR(LAMBDA(x,SEC(1E308*x^2)),0,3)", [1.0, 0.0, 0.0, 0.0]],
  ["=TAYLOR(LAMBDA(x,CSC(1+1E308*x^2)),0,3)", [1.1883951057781212, 0.0, -7.630597222326295e307, 0.0]],
  ["=TAYLOR(LAMBDA(x,SEC(1E-100*x+1E308*x^2)),0,3)", [1.0, 0.0, 5e-201, 1e208]],
  ["=TAYLOR(LAMBDA(x,TAN(-0.5-1E308*x^2+3*x^3)),0,3)", [-0.5463024898437905, 0.0, -1.298446410409525e308, 3.8953392312285744]],
  ["=TAYLOR(LAMBDA(x,SEC(2+1E200*x)),0,1)", [-2.402997961722381, 5.25064633769958e200]],
  ["=TAYLOR(LAMBDA(x,CSC(-1-1.5E308*x^2)),0,2)", [-1.1883951057781212, 0.0, 1.1445895833489443e308]],
];

// #NUM! on purpose. The first four cancel: the rounded start's error, carried exactly, is no longer small beside the
// coefficient. The SEC after them had a sine past the doubles that the quotient dropped, and answered a wrong 0. Then
// true overflows, a series another rule reads, a point other than 0, and an argument past the circular limit.
const REFUSED = [
  "=TAYLOR(LAMBDA(x,TAN(0.5+1.4E154*x-1.0707528800938292E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,COT(1+1.3E154*x+1.0851365209290188E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,SEC(0.5+1E154*x-1.4615463507000164E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,CSC(1+1E154*x+1.420796478261782E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,SEC(0.5+7.745966692414834E153*x-8.769278104200098E307*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,TAN(1E200*x)),0,3)",
  "=TAYLOR(LAMBDA(x,SEC(1E308*x^2)),0,4)",
  "=TAYLOR(LAMBDA(x,0.5*TAN(1E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,TAN(1E308*x^2)),1E-160,2)",
  "=TAYLOR(LAMBDA(x,TAN(134217728+1E308*x^2)),0,2)",
];

const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");

function assertClose(formula: string, expected: readonly number[]): void {
  const answer = spilledColumnBeside(formula, [[0]]);
  assert.ok(isNumbers(answer) && answer.length === expected.length, `${formula}: ${JSON.stringify(answer)}`);
  answer.forEach((value, k) => {
    const reference = expected[k] ?? Number.NaN;
    const tolerance = ROUNDINGS_PER_ORDER * (k + 1) * Number.EPSILON * Math.abs(reference);
    assert.ok(Math.abs(value - reference) <= tolerance, `${formula} at k = ${k}: ${value}, mpmath ${reference}`);
  });
}

describe("TAYLOR of TAN, COT, SEC and CSC whose recurrence passes the largest double", () => {
  REFERENCE.forEach(([formula, expected]) => {
    it(formula, () => assertClose(formula, expected));
  });

  it("answers #NUM! where the start's rounding is not small beside a coefficient, a coefficient overflows, or the rule may not recover", () => {
    REFUSED.forEach((formula) => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"], formula));
  });

  it("keeps the errors at a pole", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,COT(1E308*x^2)),0,2)", [[0]]), ["#NUM!"]);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,CSC(1E308*x^2)),0,2)", [[0]]), ["#NUM!"]);
  });

  it("answers as before where nothing leaves the doubles", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,TAN(x)),0,3)", [[0]]), [0, 1, 0, 0.33333333333333337]);
  });
});

// The oracle: the same equations in plain fractions, g_k = (σ/k) Σ j·a_j·(1 + g²)_{k−j}, h_k = (σ/k) Σ j·a_j·(h·g)_{k−j}.
const product = (p: readonly Fraction[], q: readonly Fraction[], m: number): Fraction =>
  Array.from({ length: m + 1 }, (_, i) => multiply(p[i] ?? fraction(0n), q[m - i] ?? fraction(0n))).reduce(add, fraction(0n));

function oracleStep(a: readonly Fraction[], sign: bigint, factor: (m: number) => Fraction, g: Fraction[]): void {
  const k = g.length;
  const sum = Array.from({ length: k }, (_, i) => multiply(multiply(fraction(BigInt(i + 1)), a[i + 1] ?? fraction(0n)), factor(k - i - 1))).reduce(
    add,
    fraction(0n),
  );
  g.push(multiply(sum, fraction(sign, BigInt(k))));
}

function oracleSeries(a: readonly number[], g0: number, h0: number, sign: bigint): { g: Fraction[]; h: Fraction[] } {
  const exact = a.map(exactFraction);
  const [g, h] = [[exactFraction(g0)], [exactFraction(h0)]];
  Array.from({ length: a.length - 1 }).forEach(() => {
    oracleStep(exact, sign, (m) => add(product(g, g, m), fraction(m === 0 ? 1n : 0n)), g);
    oracleStep(exact, sign, (m) => product(h, g, m), h);
  });
  return { g, h };
}

const DECADES = [-3, -1, 0, 1, 3];
const drawn = (random: Random): number => (random() < 0.25 ? 0 : (random() * 2 - 1) * 10 ** pick(random, DECADES));

describe(`the exact tangent series against a fraction oracle (seed ${SEED}; rerun with TAYLOR_TANGENT_SEED=${SEED})`, () => {
  it("rounds each coefficient of TAN and SEC (and COT and CSC) of the rounded start once, bit for bit", () => {
    forTrials(SEED, TRIALS, (random) => {
      const a = Array.from({ length: 2 + Math.floor(random() * 5) }, () => drawn(random));
      const sign = random() < 0.5 ? 1 : -1;
      const [g0, h0] = [Math.tan(a[0] ?? 0), 1 / Math.cos(a[0] ?? 0)];
      const g = riccatiSeries(a, roundedStart(g0, 0), sign);
      const [gTail, hTail] = [roundedTail(g), roundedTail(companionSeries(a, g, roundedStart(h0, 0), sign))];
      const expected = oracleSeries(a, g0, h0, BigInt(sign));
      assert.deepEqual(
        gTail,
        expected.g.slice(1).map((q) => nearestDouble(q)),
        `g of ${JSON.stringify(a)}`,
      );
      assert.deepEqual(
        hTail,
        expected.h.slice(1).map((q) => nearestDouble(q)),
        `h of ${JSON.stringify(a)}`,
      );
    });
  });

  it("declines a coefficient whose bound is past the limit, and passes an exact zero", () => {
    assert.equal(roundedTail([roundedStart(1, 0), { value: { integer: 1n, power: 0 }, error: { integer: 1n, power: -39 } }]), null);
    assert.deepEqual(roundedTail([roundedStart(1, 0), { value: { integer: 1n, power: 0 }, error: { integer: 1n, power: -41 } }]), [1]);
    assert.deepEqual(roundedTail([roundedStart(1, 0), roundedStart(0, Number.EPSILON)]), [0]);
    assert.equal(roundedTail([roundedStart(1, 0), { value: { integer: 0n, power: 0 }, error: { integer: 1n, power: -60 } }]), null);
  });
});
