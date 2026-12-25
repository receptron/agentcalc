/**
 * TAYLOR of LN(a) whose recurrence forms a product j·l_j·a_(k−j) or a quotient below the normal doubles that the division
 * by a₀ lifts back into a normal coefficient, where the plain recurrence answered a wrong 0 (#632). Reference values
 * from tests/tools/generate_taylor_ln_underflow_reference.py (mpmath); the generated check compares lnSeries with the
 * exact rational coefficients. Rerun it with TAYLOR_LN_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lnSeries, scaledLnSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { absolute, atMostRational, dividedBy, minus, plus, rationalOf, times, type Rational } from "./exactRational.ts";
import { forTrials, type Random } from "./seededRandom.ts";

interface Reference {
  formula: string;
  coefficients: (number | null)[];
}

const SEED = Number(process.env["TAYLOR_LN_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 400;
// A coefficient taken from the scaled route is within this share of itself, plus, below the normal doubles, one step of
// the subnormal grid; a plain one the route keeps is within it too.
const RELATIVE_TOLERANCE = 2 ** -40;
const SUBNORMAL_STEP = 2 ** -1074;
const LONGEST = 6;
// The start sits this many powers of two below 1, and each later coefficient about RATIO more below the one before, so
// the recurrence's products, near a₀·(a₁/a₀)^k, leave the normal doubles while the coefficients, near (a₁/a₀)^k, need not.
const LEAST_START_SHIFT = 100;
const START_SHIFTS = 600;
const LEAST_RATIO = 40;
const RATIOS = 220;
// Most trials must answer every coefficient: a NaN is a coefficient the scaled route could not vouch for.
const MOST_REFUSED = 0.2;

const REFERENCE: Reference[] = JSON.parse(readFileSync(new URL("./fixtures/taylor-ln-underflow-reference.json", import.meta.url), "utf8"));

const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");
const isClose = (value: number, reference: number): boolean => Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference) + SUBNORMAL_STEP;

describe("TAYLOR of LN whose recurrence underflows before its division by a₀ (#632)", () => {
  REFERENCE.filter(({ coefficients }) => coefficients.every((value) => value !== null)).forEach(({ formula, coefficients }) => {
    it(formula, () => {
      const answer = spilledColumnBeside(formula, [[0]]);
      assert.ok(isNumbers(answer) && answer.length === coefficients.length, `${formula}: ${JSON.stringify(answer)}`);
      answer.forEach((value, k) => assert.ok(isClose(value, coefficients[k] ?? Number.NaN), `${formula} at k = ${k}: ${value}, mpmath ${coefficients[k]}`));
    });
  });

  it("answers the issue's x² coefficient, and its lifted product", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,LN(1E-100+1E-250*x)),0,2)", [[0]]), [-230.25850929940458, 1e-150, -5e-301]);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,1E300*LN(1E-100+1E-250*x)),0,2)", [[0]]), [-2.3025850929940457e302, 1e150, -0.5]);
  });

  // x³'s coefficient, 1E−450/3, is below the doubles; the root answers it from the scaled route, a series a later step
  // reads keeps the plain 0 its bound allows.
  it("answers a coefficient below the doubles at the root from the scaled route", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,LN(1E-100+1E-250*x)),0,3)", [[0]]), [-230.25850929940458, 1e-150, -5e-301, 0]);
    assert.deepEqual(scaledLnSeries([1e-100, 1e-250, 0, 0]), [-230.25850929940458, 1e-150, -5e-301, 0]);
    assert.equal(scaledLnSeries([0, 1]), null);
    assert.equal(scaledLnSeries([1e-100, Number.POSITIVE_INFINITY]), null);
  });

  it("keeps the plain recurrence where no step loses digits", () => {
    assert.deepEqual(lnSeries([1, 1, 0, 0]), [0, 1, -0.5, 0.3333333333333333]);
    assert.deepEqual(lnSeries([1e-100, 1, 0]), [-230.25850929940458, 1e100, -5e199]);
    assert.equal(lnSeries([0, 1]), null);
    assert.equal(lnSeries([-1, 1]), null);
  });
});

/** LN's coefficients past the start, exactly: l_k = (a_k − (1/k) Σ_{j=1}^{k−1} j·l_j·a_{k−j}) / a₀. */
function exactLn(a: readonly number[]): Rational[] {
  const exact = a.map(rationalOf);
  const start = exact[0] ?? rationalOf(1);
  return exact.slice(1).reduce<Rational[]>((built, coefficient, index) => {
    const k = index + 1;
    const sum = built.reduce((total, earlier, i) => plus(total, times(times(rationalOf(i + 1), earlier), exact[k - i - 1] ?? rationalOf(0))), rationalOf(0));
    built.push(dividedBy(minus(coefficient, dividedBy(sum, rationalOf(k))), start));
    return built;
  }, []);
}

/** Whether `value` is within the tolerance of the exact coefficient. */
const isExactlyClose = (value: number, exact: Rational): boolean =>
  atMostRational(absolute(minus(rationalOf(value), exact)), plus(times(rationalOf(RELATIVE_TOLERANCE), absolute(exact)), rationalOf(SUBNORMAL_STEP)));

/** A series whose start sits far below 1 and whose later coefficients shrink by a large ratio, or are 0. */
function shrinkingSeries(random: Random): number[] {
  const length = 2 + Math.floor(random() * (LONGEST - 1));
  const start = LEAST_START_SHIFT + Math.floor(random() * START_SHIFTS);
  const ratio = LEAST_RATIO + Math.floor(random() * RATIOS);
  const near = (shift: number): number => (random() < 1 / 2 ? -1 : 1) * (1 + random()) * 2 ** -shift;
  return Array.from({ length }, (_, k) => (k === 0 ? Math.abs(near(start)) : k > 1 && random() < 1 / 2 ? 0 : near(start + k * ratio)));
}

describe("LN's series against its exact coefficients", () => {
  // Each step's products are exact, but x³'s sum, 2^−1060, divided by 3 rounds below the normal doubles; and, in the
  // second, x²'s quotient by a₀ = 2^272 does, a coefficient x³'s product with 2^476 lifts back.
  [
    [2 ** -73, -(2 ** -402), 0, 0],
    [2 ** 272, 2 ** -859, 0, 2 ** 476, 0],
  ].forEach((a) => {
    it(`answers ${JSON.stringify(a)}, whose loss only a quotient shows`, () => {
      const answer = lnSeries(a) ?? [];
      exactLn(a).forEach((exact, index) => assert.ok(isExactlyClose(answer[index + 1] ?? Number.NaN, exact), `at k = ${index + 1}: ${answer[index + 1]}`));
    });
  });

  it(`answers every finite coefficient within the tolerance of the exact one (seed ${SEED})`, () => {
    let refused = 0;
    forTrials(SEED, TRIALS, (random) => {
      const a = shrinkingSeries(random);
      const answer = lnSeries(a) ?? [];
      const label = `seed ${SEED}: ${JSON.stringify(a)}`;
      if (!answer.every(Number.isFinite)) refused += 1;
      exactLn(a).forEach((exact, index) => {
        const value = answer[index + 1] ?? Number.NaN;
        assert.ok(!Number.isFinite(value) || isExactlyClose(value, exact), `${label} at k = ${index + 1}: ${value}`);
      });
    });
    assert.ok(refused <= MOST_REFUSED * TRIALS, `seed ${SEED}: ${refused} of ${TRIALS} refused`);
  });
});
