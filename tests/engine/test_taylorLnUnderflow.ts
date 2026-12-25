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
const SMALLEST_NORMAL = 2 ** -1022;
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

  // x²'s coefficient, −5E−313, is below the normal doubles, where the bounded route vouches for no double, so lnSeries
  // answers NaN; only the root, whose answer no later step reads, takes the scaled series whole.
  it("answers a coefficient below the normal doubles at the root from the scaled route", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,LN(1E-100+1E-256*x)),0,2)", [[0]]), [-230.25850929940458, 9.999999999999999e-157, -5e-313]);
    assert.ok(Number.isNaN(lnSeries([1e-100, 1e-256, 0])?.[2]));
    assert.deepEqual(scaledLnSeries([1e-100, 1e-250, 0, 0]), [-230.25850929940458, 1e-150, -5e-301, 0]);
    assert.equal(scaledLnSeries([0, 1]), null);
    assert.equal(scaledLnSeries([1e-100, Number.POSITIVE_INFINITY]), null);
  });

  // Where no step loses digits the plain coefficients stand: the third's x², 2^−1031 less an exact 2^−1030/2, is an exact
  // 0, and the fourth's x³, a cancellation to 0, has no scaled series at all.
  it("keeps the plain recurrence where no step loses digits", () => {
    assert.deepEqual(lnSeries([1, 1, 0, 0]), [0, 1, -0.5, 0.3333333333333333]);
    assert.deepEqual(lnSeries([1e-100, 1, 0]), [-230.25850929940458, 1e100, -5e199]);
    assert.deepEqual(lnSeries([1, 2 ** -515, 2 ** -1031]), [0, 2 ** -515, 0]);
    assert.equal(scaledLnSeries([1, 2 ** -515, 2 ** -1031]), null);
    assert.deepEqual(lnSeries([3, 3, 1, 0]), [1.0986122886681096, 1, -0.16666666666666666, 0]);
    assert.equal(scaledLnSeries([3, 3, 1, 0]), null);
    assert.equal(lnSeries([0, 1]), null);
    assert.equal(lnSeries([-1, 1]), null);
  });

  // Each plain value below is held within 2^−40 by every value its bound allows, so it stands where the scaled route
  // would round otherwise: x², after its own product 1E−310 and that product's half lost digits, is
  // −5.0000000000002315E−211 (scaled −5E−211); x³, after x²'s loss, is 2995917418.2013297 (scaled 2995917418.20133).
  it("keeps a plain coefficient its bound holds after a loss", () => {
    assert.equal(lnSeries([1e-100, 1e-205, 0])?.[2], -5.0000000000002315e-211);
    const answer = lnSeries([1.0942828485456369e-100, 1e-250, 0, 3.278381046396841e-91]);
    assert.deepEqual(answer, [-230.16841008353333, 9.138405132905592e-151, -4.175522418655764e-301, 2995917418.2013297]);
  });

  // Near the smallest normal, 2^−40 of x² would round onto the subnormal grid; the allowance stays exact. Every value the
  // first's bound allows is not within 2^−40 of its plain −3.2765184060529756E−308, so the scaled value stands; the
  // second's plain −2.6854031249975617E−308 is held (scaled −2.6854031250000004E−308).
  it("decides a coefficient near the smallest normal by its exact allowance", () => {
    assert.equal(spilledColumnBeside("=TAYLOR(LAMBDA(x,LN(0.0001+2.55989E-158*x)),0,2)", [[0]])[2], -3.27651840605e-308);
    assert.equal(spilledColumnBeside("=TAYLOR(LAMBDA(x,LN(0.0001+2.3175E-158*x)),0,2)", [[0]])[2], -2.6854031249975617e-308);
  });

  // The plain x², −3.1515561799971333E−212, is within 2^−40 of some value its bound allows but not of every one: the
  // bound's own answer, within 2^−40 of mpmath's −3.1515561800000006E−212, stands instead.
  it("takes the scaled answer where the bound does not hold the plain one within the limit", () => {
    const answer = spilledColumnBeside("=TAYLOR(LAMBDA(x,LN(1E-100+2.5106E-206*x)),0,2)", [[0]]);
    assert.ok(isClose(Number(answer[2]), -3.1515561800000006e-212), `${answer[2]}`);
  });

  // x²'s plain value, a subnormal 1.2179169654985233E−308, is near some value its bound allows but not within 2^−40 of
  // itself plus one step of every one: the root takes the scaled series, within that of mpmath's 1.217916965499655E−308.
  it("takes the scaled answer where the bound does not hold a subnormal plain one", () => {
    const answer = spilledColumnBeside("=TAYLOR(LAMBDA(x,LN(0.000295381708846425+1.69635642343313E-156*x+4.87462544701068E-309*x^2)),0,2)", [[0]]);
    assert.ok(isClose(Number(answer[2]), 1.217916965499655e-308), `${answer[2]}`);
  });

  // l₃ overflows before any step loses digits, and x², a cancellation, is far off: the series stays #NUM!, where a
  // recovery from steps past the overflow would show that x².
  it("leaves #NUM! where a coefficient overflows before any loss", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,LN(1E249+1E269*x+5E288*x^2+1.6E308*x^3)),0,6)", [[0]]), ["#NUM!"]);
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

/** LN's plain recurrence, worked here apart from the engine. */
const plainLn = (a: readonly number[]): number[] =>
  a.reduce<number[]>((built, coefficient, k) => {
    const start = a[0] ?? 1;
    const stepSum = built.slice(1, k).reduce((total, earlier, i) => total + (i + 1) * earlier * (a[k - i - 1] ?? 0), 0);
    built.push(k === 0 ? Math.log(start) : (coefficient - stepSum / k) / start);
    return built;
  }, []);

const isSame = (x: Rational, y: Rational): boolean => minus(x, y).numerator === 0n;

/** Whether a rounded product or quotient differs from the exact one below the normal doubles. */
const lostBelowNormal = (rounded: number, exact: Rational): boolean => Math.abs(rounded) < SMALLEST_NORMAL && !isSame(rationalOf(rounded), exact);

/** Whether plain step k rounded a product j·l_j·a_(k−j), its sum's quotient by k or its quotient by a₀ below the normal
 *  doubles, judged exactly. */
function stepLoses(a: readonly number[], plain: readonly number[], k: number): boolean {
  const term = (j: number): number => j * (plain[j] ?? 0);
  const products = Array.from({ length: k - 1 }, (_, i) => i + 1).some((j) => {
    const factor = a[k - j] ?? 0;
    return factor !== 0 && term(j) !== 0 && lostBelowNormal(term(j) * factor, times(rationalOf(term(j)), rationalOf(factor)));
  });
  const stepSum = Array.from({ length: k - 1 }, (_, i) => i + 1).reduce((total, j) => total + term(j) * (a[k - j] ?? 0), 0);
  const numerator = (a[k] ?? 0) - stepSum / k;
  const quotients =
    (stepSum !== 0 && lostBelowNormal(stepSum / k, dividedBy(rationalOf(stepSum), rationalOf(k)))) ||
    (numerator !== 0 && lostBelowNormal(numerator / (a[0] ?? 1), dividedBy(rationalOf(numerator), rationalOf(a[0] ?? 1))));
  return products || quotients;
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
  // second, x's quotient by a₀ = 2^272, 2^−1131, rounds to 0, a coefficient x⁴'s product with a₃ = 2^476 lifts back.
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
      const plain = plainLn(a);
      const firstLost = plain.findIndex((_, k) => k > 0 && stepLoses(a, plain, k));
      exactLn(a).forEach((exact, index) => {
        const k = index + 1;
        const value = answer[k] ?? Number.NaN;
        // Before any loss the plain recurrence answers, its own cancellation included.
        if (firstLost < 0 || k < firstLost) return assert.equal(value, plain[k], `${label} at k = ${k}`);
        assert.ok(!Number.isFinite(value) || isExactlyClose(value, exact), `${label} at k = ${k}: ${value}`);
      });
    });
    assert.ok(refused <= MOST_REFUSED * TRIALS, `seed ${SEED}: ${refused} of ${TRIALS} refused`);
  });
});
