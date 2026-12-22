/**
 * TAYLOR of ASIN, ACOS, ATAN, ASINH, ACOSH and ATANH, the integral of a′·g(a), where a step in doubles leaves them: a²
 * or a′ past the largest double once gave a false 0 or #NUM! for a finite coefficient. There the coefficients are worked
 * exactly. Fixed cases are tests/tools/generate_taylor_inverse_reference.py's (mpmath through logarithms, from the
 * inputs as doubles); ATAN's and ATANH's g = 1/(1 ± a²) is rational, so they are also checked bit for bit against an
 * oracle in BigInt fractions over generated series. Rerun with TAYLOR_INVERSE_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactInverseTail, type InverseShape } from "../../src/engine/functions/exact-inverse-series-math.ts";
import { SERIES_RULES } from "../../src/engine/functions/taylor-rules.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { dividedBy, minus, nearestDouble, plus, rationalOf, times, type Rational } from "./exactRational.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_INVERSE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 120;
const LONGEST = 5;
const DECADES = [-320, -300, -150, -20, 0, 20, 150, 300, 307];
const ZERO_SHARE = 0.25;

const ATAN: InverseShape = { squareSign: 1, oneSign: 1, root: false, negated: false };
const ATANH: InverseShape = { squareSign: -1, oneSign: 1, root: false, negated: false };

const ZERO = rationalOf(0);
const at = (series: readonly Rational[], k: number): Rational => series[k] ?? ZERO;
const sumOver = (count: number, term: (j: number) => Rational): Rational => Array.from({ length: count }, (_, j) => term(j)).reduce(plus, ZERO);

/** a′/(squareSign·a² + 1) integrated, past the start, every step a fraction. */
function rationalOracle(a: readonly number[], squareSign: number): number[] {
  const terms = a.map(rationalOf);
  const n = terms.length;
  const square = terms.map((_, k) => sumOver(k + 1, (i) => times(at(terms, i), at(terms, k - i))));
  const radicand = square.map((term, k) => plus(times(term, rationalOf(squareSign)), k === 0 ? rationalOf(1) : ZERO));
  const reciprocal = radicand.reduce<Rational[]>((done, _, k) => {
    const carried = sumOver(k, (m) => times(at(radicand, m + 1), at(done, k - 1 - m)));
    return [...done, dividedBy(minus(k === 0 ? rationalOf(1) : ZERO, carried), at(radicand, 0))];
  }, []);
  const slope = terms.map((_, j) => times(rationalOf(j + 1), at(terms, j + 1)));
  const integrand = slope.map((_, k) => sumOver(k + 1, (j) => times(at(slope, j), at(reciprocal, k - j))));
  return Array.from({ length: n - 1 }, (_, i) => nearestDouble(dividedBy(at(integrand, i), rationalOf(i + 1))));
}

const coefficient = (random: Random): number => (random() < ZERO_SHARE ? 0 : (random() < 1 / 2 ? -1 : 1) * (1 + random()) * 10 ** pick(random, DECADES));

/** A start inside ATANH's domain, or any for ATAN. */
function drawSeries(random: Random, insideUnit: boolean): number[] {
  const start = insideUnit ? (random() - 1 / 2) * 1.9 : coefficient(random);
  return [start, ...Array.from({ length: Math.floor(random() * LONGEST) }, () => coefficient(random))];
}

const ruleOf = (name: string, a: readonly number[]): unknown => SERIES_RULES[name]?.([[...a]], { length: a.length });

describe("an inverse function whose steps in doubles leave the range", () => {
  it("answers the coefficients mpmath gives, where a² or a′ passes the largest double", () => {
    const cases: [string, number[], number[]][] = [
      ["ASIN", [0, 0, 1e308, 0, 0], [0, 1e308, 0, 0]],
      ["ACOS", [0, 0, 1e308, 0, 0], [0, -1e308, 0, 0]],
      ["ATANH", [0, 0, 1e308, 0, 0], [0, 1e308, 0, 0]],
      ["ASINH", [1e308, 1e307, 0, 0], [0.09999999999999999, -0.005, 0.0003333333333333333]],
      ["ASINH", [1e200, 1e199, 0, 0, 0], [0.10000000000000002, -0.005000000000000001, 0.0003333333333333335, -2.500000000000001e-5]],
      ["ACOSH", [2, 0, 1e308], [0, 5.773502691896257e307]],
      ["ATAN", [1e308, 1e308], [1e-308]],
      ["ATAN", [1e200, 1e305, 0, 0], [1e-95, -10000000000.0, 1e115]],
      ["ATAN", [1e160, 1e159, 0, 0, 0], [9.999999999999998e-162, -9.999999999999998e-163, 9.999999999999998e-164, -9.999999999999998e-165]],
      // a ≈ A·e^(rx): the x² coefficient nearly cancels, where rounding a² first answered a large wrong value.
      ["ASINH", [75 * 2 ** 520, 75 * 3 * 2 ** 620, (75 * 9 * 2 ** 720) / 2], [3.802951800684688e30, 1.0911730452030541e-256]],
      ["ATAN", [5 * 2 ** 520, 5 * 3 * 2 ** 620, 5 * 9 * 2 ** 720], [2.2159148682685765e-127, 0]],
      // The factor's last term overflows though the integral drops it; the rounded x² cancelled to 0.
      ["ATANH", [0.9999999999, 1e140, -4.99999958579818e289], [4.99999958654818e149, 1.2500000876431404e289]],
      // The square and factor stay finite, but the product's x² is NaN, which the integral would drop.
      ["ATAN", [2, 1e110, 4e219], [2e109, -6.564347691428639e202]],
      // A start off 0 brings the radicand's sign into x².
      ["ASIN", [0.5, 0, 1e308], [0, 1.1547005383792515e308]],
      ["ACOS", [0.5, 0, 1e308], [0, -1.1547005383792515e308]],
    ];
    cases.forEach(([name, a, tail]) => {
      const series = ruleOf(name, a);
      assert.ok(Array.isArray(series), `${name}(${JSON.stringify(a)}): ${String(series)}`);
      // The sign of a zero coefficient is not part of the answer.
      assert.deepEqual(
        series.slice(1).map((value) => (value === 0 ? 0 : value)),
        tail,
        `${name}(${JSON.stringify(a)})`,
      );
    });
  });

  it("answers #NUM! where the true coefficient itself passes the largest double", () => {
    assert.equal(String(ruleOf("ATANH", [0.9999999999, 0, 3.5953865671722714e298])), "#NUM!");
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,ASIN(1E308*x^2)),0,6)", [[0]]), ["#NUM!"]);
  });

  it("answers the cases of #169 through TAYLOR", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,ASIN(1E308*x^2)),0,2)", [[0]]), [0, 0, 1e308]);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,ASINH(1E308+1E307*x)),0,1)", [[0]]), [709.889355822726, 0.09999999999999999]);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,ATAN(1E308+1E308*x)),0,1)", [[0]]), [Math.PI / 2, 1e-308]);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,ATAN(1E200+1E305*x)),0,3)", [[0]]), [Math.PI / 2, 1e-95, -10000000000.0, 1e115]);
  });

  it(`works ATAN's and ATANH's coefficients exactly, bit for bit with fractions (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const [shape, insideUnit] = random() < 1 / 2 ? [ATAN, false] : [ATANH, true];
      const a = drawSeries(random, insideUnit);
      const [answer, expected] = [exactInverseTail(a, shape), rationalOracle(a, shape.squareSign)];
      assert.ok(answer !== null, `seed ${SEED}: ${JSON.stringify(a)}`);
      expected.forEach((value, k) =>
        assert.ok(
          Object.is(answer[k], value) || (value === 0 && answer[k] === 0),
          `seed ${SEED}: ${JSON.stringify(a)}: ${JSON.stringify(answer)}, expected ${JSON.stringify(expected)}`,
        ),
      );
    });
  });

  it("refuses a radicand that starts at 0, or below it for a root", () => {
    assert.equal(exactInverseTail([1, 1], { squareSign: -1, oneSign: 1, root: true, negated: false }), null);
    assert.equal(exactInverseTail([0.5, 1], { squareSign: 1, oneSign: -1, root: true, negated: false }), null);
    assert.equal(exactInverseTail([1, 1], ATANH), null);
  });
});

describe("an inverse function whose steps stay in the doubles", () => {
  it("keeps the plain integral's answer, bit for bit", () => {
    const cases: [string, number[], number[]][] = [
      ["ASIN", [0.5, 0.25, 0.1, 0], [0.5235987755982989, 0.28867513459481287, 0.13952631505415955, 0.027263762711732326]],
      ["ACOS", [0.5, 0.25, 0.1, 0], [1.0471975511965979, -0.28867513459481287, -0.13952631505415955, -0.027263762711732326]],
      ["ATAN", [2, 1, 0.5, 0.25], [1.1071487177940904, 0.2, 0.020000000000000004, -0.0006666666666666673]],
      ["ASINH", [2, 1, 0.5, 0.25], [1.4436354751788103, 0.4472135954999579, 0.13416407864998736, 0.04323064756499594]],
      ["ACOSH", [2, 1, 0.5, 0.25], [1.3169578969248166, 0.5773502691896257, 0.09622504486493763, 0.04811252243246881]],
      ["ATANH", [0.5, 0.25, 0.1, 0], [0.5493061443340548, 0.3333333333333333, 0.18888888888888888, 0.06604938271604939]],
    ];
    cases.forEach(([name, a, expected]) => assert.deepEqual(ruleOf(name, a), expected, name));
  });
});
