/**
 * TAYLOR of SIN, COS, SINH and COSH where j·a_j or a product of the sine and cosine recurrence passes the largest
 * double though the coefficient does not, which once gave #NUM!. Values from
 * tests/tools/generate_taylor_function_overflow_reference.py (mpmath, 120 digits).
 *
 * The recovery is a permitted list, and it refuses recoverable cases on purpose. It answers only for SIN, COS, SINH or
 * COSH as TAYLOR's whole answer, of an argument written as an exact polynomial (test_taylorExactPolynomial.ts) and
 * expanded at 0, and takes no coefficient whose value and error bound together reach the largest double. Everything
 * else answers as before, #NUM! here: a series another rule reads (a quotient such as TAN, a product), an argument
 * whose coefficients a rounded operation formed, a point other than 0, a coefficient near the largest double.
 * Rerun with TAYLOR_FUNCTION_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { recoveredSineCosine, sineCosine, type Series } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { at, sumOver } from "./truncatedSeries.ts";

const SEED = Number(process.env["TAYLOR_FUNCTION_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2_000;
const LONGEST = 7;
// The plain recurrence rounds every step, so a coefficient is a few roundings from mpmath's.
const RELATIVE_TOLERANCE = 2 ** -48;
// Decades an ordinary start and later coefficient are drawn from: small enough that sinh and cosh of the start and
// every product of the recurrence stay far inside the doubles.
const START_DECADES = [-5, -1, 0, 1];
const LATER_DECADES = [-100, -5, -1, 0, 1, 5];
const ZERO_SHARE = 0.25;

const REFERENCE: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,SIN(1E308*x^2)),0,4)", [0, 0, 1e308, 0, 0]],
  ["=TAYLOR(LAMBDA(x,SIN(1+1E308*x^2)),0,2)", [0.8414709848078965, 0, 5.403023058681397e307]],
  ["=TAYLOR(LAMBDA(x,COS(1E308*x^2)),0,3)", [1, 0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,SINH(1E308*x^2)),0,2)", [0, 0, 1e308]],
  ["=TAYLOR(LAMBDA(x,COSH(0.5+1E308*x^2)),0,2)", [1.1276259652063807, 0, 5.210953054937474e307]],
  ["=TAYLOR(LAMBDA(x,COS(1+1E308*x^2)),0,2)", [0.5403023058681398, 0, -8.414709848078965e307]],
  ["=TAYLOR(LAMBDA(x,SINH(1.2E-8+1.7E308*x^2)),0,2)", [1.2e-8, 0, 1.7000000000000001e308]],
];

// Each is #NUM! on purpose, as before. For the first four quotients a recovered sine and cosine, each within the limit
// of itself, cancel in the quotient into a wrong answer (test_taylorTangentOverflow.ts holds the quotients' own route); the rest are refused by the rule, whatever a recovery would
// have given. SINH's x² coefficient, MAX_VALUE·cosh(1.2E-8), lies past the largest double by more than half an ulp.
// In Codex's three arguments a rounded sum or product lost the slope, which would have read as exact. In the two SINs
// after them the recurrence cancels a finite coefficient, or overflows one, beside a recoverable one. A parameter
// spelled as the root's function shadows it, so that LAMBDA fails when called.
const REFUSED = [
  "=TAYLOR(LAMBDA(x,TAN(0.5+1.4E154*x-1.0707528800938292E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,COT(1+1.3E154*x+1.0851365209290188E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,SEC(0.5+1E154*x-1.4615463507000164E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,CSC(1+1E154*x+1.420796478261782E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,0.5*SIN(1E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,SIN(1E308*x^2)),1E-160,2)",
  "=TAYLOR(LAMBDA(x,SINH(1.2E-8+1.7976931348623157E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,COS((1E180*x+2E154*x)-1E180*x+1E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,COS(1E-200*x*1E-200*1E300*1E255+1E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,COS(1E-200*x*1E-200*1E300*1E254+1E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(x,SIN(1+x+0.778703862327451*x^2+1E308*x^3)),0,3)",
  "=TAYLOR(LAMBDA(x,SIN(1+1.2E154*x+1.1213335617515298E308*x^2)),0,2)",
  "=TAYLOR(LAMBDA(sin,SIN(1E308*sin^2)),0,2)",
  "=TAYLOR(LAMBDA(Cos,COS(1+1E308*Cos^2)),0,2)",
  "=TAYLOR(LAMBDA(sinh,SINH(1E308*sinh^2)),0,2)",
  "=TAYLOR(LAMBDA(COSH,COSH(1E308*COSH^2)),0,2)",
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

describe("TAYLOR of a sine or cosine whose recurrence passes the largest double", () => {
  REFERENCE.forEach(([formula, expected]) => {
    it(formula, () => assertClose(formula, expected));
  });

  REFUSED.forEach((formula) => {
    it(`refuses ${formula}`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]));
  });

  it("recovers the sine where the cosine beside it truly overflows", () => {
    const { sine, cosine } = recoveredSineCosine([0, 0, 1e308, 0, 0], false);
    assert.deepEqual(sine, [0, 0, 1e308, 0, 0]);
    assert.ok(!cosine.every(Number.isFinite));
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,COS(1E308*x^2)),0,4)", [[0]]), ["#NUM!"]);
  });

  it("keeps every coefficient of a series the plain recurrence kept, a signed zero included", () => {
    // The plain cosine's x³ coefficient is 3·1E308·0, no number, so the cosine is recovered; its x coefficient is the
    // plain −0, which the scaled sum would answer as 0.
    const { cosine } = recoveredSineCosine([0, 1.1, 0.1, 1e308], false);
    assert.ok(cosine.every(Number.isFinite), JSON.stringify(cosine));
    assert.ok(Object.is(cosine[1], -0));
  });
});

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

const coefficient = (random: Random, decades: readonly number[]): number =>
  random() < ZERO_SHARE ? 0 : (random() < 1 / 2 ? -1 : 1) * (1 / 2 + random()) * 10 ** pick(random, decades);
const seriesOf = (random: Random): number[] =>
  Array.from({ length: 1 + Math.floor(random() * LONGEST) }, (_, k) => coefficient(random, k === 0 ? START_DECADES : LATER_DECADES));
const sameBits = (u: readonly number[], v: readonly number[]): boolean => u.length === v.length && u.every((value, k) => Object.is(value, v[k]));

describe("TAYLOR's sine and cosine on ordinary series", () => {
  it("answer the plain recurrence bit for bit, recovered or not", () => {
    forTrials(SEED, TRIALS, (random) => {
      const a = seriesOf(random);
      const hyperbolic = random() < 1 / 2;
      const plain = plainSineCosine(a, hyperbolic);
      const label = `seed ${SEED}: ${JSON.stringify(a)}`;
      assert.ok([...plain.sine, ...plain.cosine].every(Number.isFinite), `${label} left the doubles`);
      [sineCosine(a, hyperbolic), recoveredSineCosine(a, hyperbolic)].forEach((answer) =>
        assert.ok(sameBits(answer.sine, plain.sine) && sameBits(answer.cosine, plain.cosine), label),
      );
    });
  });
});
