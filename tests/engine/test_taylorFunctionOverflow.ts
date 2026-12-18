/**
 * TAYLOR of SIN, COS, SINH and COSH, and of TAN and SEC through them, where j·a_j or a product of the sine and cosine
 * recurrence passes the largest double though the coefficient does not, which once gave #NUM!. Values from
 * tests/tools/generate_taylor_function_overflow_reference.py (mpmath, 120 digits). Where every coefficient of the
 * plain recurrence is finite it stands bit for bit.
 * Rerun with TAYLOR_FUNCTION_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sineCosine, type Series } from "../../src/engine/functions/taylor-series-math.ts";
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
  ["=TAYLOR(LAMBDA(x,SEC(1E308*x^2)),0,3)", [1, 0, 0, 0]],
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

describe("TAYLOR's sine and cosine on ordinary series", () => {
  it("answer the plain recurrence bit for bit", () => {
    forTrials(SEED, TRIALS, (random) => {
      const a = seriesOf(random);
      const hyperbolic = random() < 1 / 2;
      const [answer, plain] = [sineCosine(a, hyperbolic), plainSineCosine(a, hyperbolic)];
      assert.ok(sameBits(answer.sine, plain.sine) && sameBits(answer.cosine, plain.cosine), `seed ${SEED}: ${JSON.stringify(a)}`);
    });
  });
});
