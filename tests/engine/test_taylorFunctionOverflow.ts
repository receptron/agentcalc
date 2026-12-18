/**
 * TAYLOR of SIN, COS, SINH, COSH and TAN, and of the inverse functions, where a step of the recurrence passes the
 * largest double though the coefficient does not: j·a_j in the sine and cosine recurrences, (k+1)·a_{k+1} in the
 * derivative an inverse function integrates, and the square of a start near the largest double in ATAN and ASINH,
 * which once gave #NUM! or a slope of 0. Values from tests/tools/generate_taylor_function_overflow_reference.py
 * (mpmath, 120 digits). Elsewhere the plain recurrence's answer stands bit for bit.
 * Rerun with TAYLOR_FUNCTION_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { derivedSeries, integratedProduct, integratedSeries, multiplySeries, sineCosine, type Series } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_FUNCTION_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2_000;
const LONGEST = 7;
// The plain recurrence rounds every step, so a coefficient is a few roundings from mpmath's.
const RELATIVE_TOLERANCE = 2 ** -48;
// The decades an ordinary coefficient is drawn from, where no step leaves the number range.
const ORDINARY_DECADES = [-100, -5, -1, 0, 1, 5, 100];
const ZERO_SHARE = 0.25;

const REFERENCE: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,SIN(1E308*x^2)),0,4)", [0, 0, 1e308, 0, 0]],
  ["=TAYLOR(LAMBDA(x,SIN(1+1E308*x^2)),0,2)", [0.8414709848078965, 0, 5.403023058681397e307]],
  ["=TAYLOR(LAMBDA(x,COS(1E308*x^2)),0,3)", [1, 0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,SINH(1E308*x^2)),0,2)", [0, 0, 1e308]],
  ["=TAYLOR(LAMBDA(x,COSH(0.5+1E308*x^2)),0,2)", [1.1276259652063807, 0, 5.210953054937474e307]],
  ["=TAYLOR(LAMBDA(x,TAN(1E308*x^2)),0,2)", [0, 0, 1e308]],
  ["=TAYLOR(LAMBDA(x,ASIN(1E308*x^2)),0,2)", [0, 0, 1e308]],
  ["=TAYLOR(LAMBDA(x,ASIN(0.5+1E308*x^2)),0,2)", [0.5235987755982989, 0, 1.1547005383792515e308]],
  ["=TAYLOR(LAMBDA(x,ACOS(1E308*x^2)),0,2)", [1.5707963267948966, 0, -1e308]],
  ["=TAYLOR(LAMBDA(x,ATANH(0.1+1E308*x^2)),0,2)", [0.10033534773107558, 0, 1.0101010101010102e308]],
  ["=TAYLOR(LAMBDA(x,ASINH(1E308+1E307*x)),0,2)", [709.889355822726, 0.09999999999999999, -0.005]],
  ["=TAYLOR(LAMBDA(x,ATAN(1E200+1E200*x)),0,2)", [1.5707963267948966, 1e-200, -1e-200]],
  ["=TAYLOR(LAMBDA(x,ATAN(1E308+1E308*x)),0,1)", [1.5707963267948966, 1e-308]],
];

const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");

function assertClose(formula: string, expected: readonly number[]): void {
  const answer = spilledColumnBeside(formula, [[0]]);
  assert.ok(isNumbers(answer) && answer.length === expected.length, `${formula}: ${JSON.stringify(answer)}`);
  answer.forEach((value, k) => {
    const reference = expected[k] ?? Number.NaN;
    assert.ok(Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference), `${formula} at k = ${k}: ${value}, mpmath ${reference}`);
  });
}

describe("TAYLOR of a function whose recurrence passes the largest double", () => {
  REFERENCE.forEach(([formula, expected]) => {
    it(formula, () => assertClose(formula, expected));
  });

  it("recovers the sine where the cosine beside it truly overflows", () => {
    const { sine, cosine } = sineCosine([0, 0, 1e308, 0, 0], false);
    assert.deepEqual(sine, [0, 0, 1e308, 0, 0]);
    assert.ok(!cosine.every(Number.isFinite));
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,COS(1E308*x^2)),0,4)", [[0]]), ["#NUM!"]);
  });

  it("keeps the plain answer where scaling the start would lose a coefficient that matters", () => {
    // x's coefficient scales below the smallest double, but times x²'s it gives x³ a coefficient near −5E-171.
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,ASINH(1.4E154+1E-170*x+1E308*x^2)),0,3)", [[0]]), ["#NUM!"]);
  });

  it("recovers nothing from a factor whose square passed the largest double", () => {
    const formula = "=TAYLOR(LAMBDA(x,ATAN(-2.7581399641931056E300-5.223801136016846E-300*x+6.495317339897156E307*x^3)),0,3)";
    assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]);
  });
});

const at = (series: Series, k: number): number => series[k] ?? 0;
const sumOver = (from: number, to: number, term: (j: number) => number): number =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => term(from + i)).reduce((total, value) => total + value, 0);

/** The sine and cosine recurrence as it was before the scaled route. */
function plainSineCosine(a: Series, hyperbolic: boolean): { sine: number[]; cosine: number[] } {
  const sine = [hyperbolic ? Math.sinh(at(a, 0)) : Math.sin(at(a, 0))];
  const cosine = [hyperbolic ? Math.cosh(at(a, 0)) : Math.cos(at(a, 0))];
  Array.from({ length: a.length - 1 }, (_, i) => i + 1).forEach((k) => {
    sine.push(sumOver(1, k, (j) => j * at(a, j) * at(cosine, k - j)) / k);
    cosine.push(((hyperbolic ? 1 : -1) * sumOver(1, k, (j) => j * at(a, j) * at(sine, k - j))) / k);
  });
  return { sine, cosine };
}

const coefficient = (random: Random): number =>
  random() < ZERO_SHARE ? 0 : (random() < 1 / 2 ? -1 : 1) * (1 / 2 + random()) * 10 ** pick(random, ORDINARY_DECADES);
const seriesOf = (random: Random): number[] => Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => coefficient(random));
const sameBits = (u: readonly number[], v: readonly number[]): boolean => u.length === v.length && u.every((value, k) => Object.is(value, v[k]));

describe("TAYLOR's sine, cosine and integrated product on ordinary series", () => {
  it("answer the plain recurrence bit for bit", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, factor] = [seriesOf(random), seriesOf(random)];
      const f = a.map((_, k) => at(factor, k));
      const hyperbolic = random() < 1 / 2;
      const [answer, plain] = [sineCosine(a, hyperbolic), plainSineCosine(a, hyperbolic)];
      const label = `seed ${SEED}: ${JSON.stringify(a)} ${JSON.stringify(f)}`;
      assert.ok(sameBits(answer.sine, plain.sine) && sameBits(answer.cosine, plain.cosine), label);
      assert.ok(sameBits(integratedProduct(1, a, f), integratedSeries(1, multiplySeries(derivedSeries(a), f))), label);
    });
  });
});
