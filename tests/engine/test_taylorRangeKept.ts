/**
 * Series products, quotients, EXP and LN whose plain recurrence passes the largest double while a coefficient does
 * not, which once made TAYLOR answer #NUM!. A coefficient the plain recurrence keeps finite stands bit for bit, or for LN,
 * whose plain steps can lose digits below the normal numbers and so keep a wrong finite value, meets the reference; one it
 * does not keep is checked against the same recurrence worked in exact rationals and rounded once, wherever that reference is
 * a normal number; EXP's is e^{a_0}, approximated in doubles, times the exact exp(a − a_0).
 * Rerun with TAYLOR_RANGE_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { divideSeries, expSeries, lnSeries, multiplySeries, type Series } from "../../src/engine/functions/taylor-series-math.ts";
import { boundedStep, exact, rounded, withinLimit, type Bounded } from "../../src/engine/functions/rangeKeptRecurrence.ts";
import { plainValue } from "../../src/engine/functions/scaledNumber.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { absolute, atMostRational, dividedBy, minus, nearestDouble, plus, rationalOf, times, type Rational } from "./exactRational.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { at, sumOver } from "./truncatedSeries.ts";
import { firstLnLoss } from "./lnStepLoss.ts";

const SEED = Number(process.env["TAYLOR_RANGE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 3_000;
const LONGEST = 7;
// The decades a coefficient is drawn from: most near the largest double, where products overflow.
const DECADES = [-100, 0, 100, 300, 305, 307, 308];
// The answer is vouched to 2^-40 of itself; the reference adds its final rounding, and EXP's also e^{a_0}'s.
const RELATIVE_TOLERANCE = 2 ** -39;
// A single recovered coefficient is vouched for to this fraction of itself.
const SCALED_ERROR_LIMIT = 2 ** -40;
// The exponents the bound helpers take in.
const SUPPORTED_EXPONENT = 2 ** 20;
// The share of trials that must recover a coefficient, so the property cannot pass by recovering none.
const LEAST_RECOVERED_SHARE = 0.02;
const EXP_START_LEAST = 690;
const EXP_START_SPAN = 30;
const EXP_TERM_DECADE = 2;
const ZERO_SHARE = 0.25;
// The reference can overflow or underflow where the answer does not, and then checks nothing.
const SMALLEST_NORMAL = 2 ** -1022;
const isNormal = (value: number): boolean => Number.isFinite(value) && Math.abs(value) >= SMALLEST_NORMAL;

const built = (length: number, next: (done: number[], k: number) => number): number[] =>
  Array.from({ length }).reduce<number[]>((done, _, k) => [...done, next(done, k)], []);

/** The recurrences as they were before the scaled route, the reference for every coefficient they keep finite. */
const plain = {
  multiply: (a: Series, b: Series): number[] => a.map((_, k) => sumOver(0, k, (j) => at(a, j) * at(b, k - j))),
  divide: (a: Series, b: Series): number[] => built(a.length, (q, k) => (at(a, k) - sumOver(1, k, (j) => at(b, j) * at(q, k - j))) / at(b, 0)),
  exp: (a: Series): number[] => built(a.length, (e, k) => (k === 0 ? Math.exp(at(a, 0)) : sumOver(1, k, (j) => j * at(a, j) * at(e, k - j)) / k)),
  ln: (a: Series): number[] =>
    built(a.length, (l, k) => (k === 0 ? Math.log(at(a, 0)) : (at(a, k) - sumOver(1, k - 1, (j) => j * at(l, j) * at(a, k - j)) / k) / at(a, 0))),
};

const ZERO: Rational = rationalOf(0);
const exactAt = (series: readonly Rational[], k: number): Rational => series[k] ?? ZERO;
const exactSumOver = (from: number, to: number, term: (j: number) => Rational): Rational =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => term(from + i)).reduce(plus, ZERO);
const exactBuilt = (length: number, next: (done: Rational[], k: number) => Rational): Rational[] =>
  Array.from({ length }).reduce<Rational[]>((done, _, k) => [...done, next(done, k)], []);
const whole = (k: number): Rational => rationalOf(k);

/** The recurrences worked in exact rationals, so no step overflows, underflows or rounds. */
const exactRecurrence = {
  multiply: (a: Rational[], b: Rational[]): Rational[] => a.map((_, k) => exactSumOver(0, k, (j) => times(exactAt(a, j), exactAt(b, k - j)))),
  divide: (a: Rational[], b: Rational[]): Rational[] =>
    exactBuilt(a.length, (q, k) =>
      dividedBy(
        minus(
          exactAt(a, k),
          exactSumOver(1, k, (j) => times(exactAt(b, j), exactAt(q, k - j))),
        ),
        exactAt(b, 0),
      ),
    ),
  /** exp(a − a₀). */
  expPastStart: (a: Rational[]): Rational[] =>
    exactBuilt(a.length, (e, k) =>
      k === 0
        ? whole(1)
        : dividedBy(
            exactSumOver(1, k, (j) => times(times(whole(j), exactAt(a, j)), exactAt(e, k - j))),
            whole(k),
          ),
    ),
  /** ln(a)'s coefficients past the first, which are rational in a. */
  lnPastStart: (a: Rational[]): Rational[] =>
    exactBuilt(a.length, (l, k) =>
      k === 0
        ? ZERO
        : dividedBy(
            minus(
              exactAt(a, k),
              dividedBy(
                exactSumOver(1, k - 1, (j) => times(times(whole(j), exactAt(l, j)), exactAt(a, k - j))),
                whole(k),
              ),
            ),
            exactAt(a, 0),
          ),
    ),
};

const exactly = (series: Series): Rational[] => series.map(rationalOf);
const nearest = (series: readonly Rational[]): number[] => series.map((value) => nearestDouble(value));

/** Each operation's answer from its exact recurrence, rounded once at the end; exp(a) is e^{a_0} times exp(a − a_0),
 *  whose e^{a_0} alone is rounded. */
const references = {
  multiply: (a: Series, b: Series): number[] => nearest(exactRecurrence.multiply(exactly(a), exactly(b))),
  divide: (a: Series, b: Series): number[] => nearest(exactRecurrence.divide(exactly(a), exactly(b))),
  exp: (a: Series): number[] => {
    const power = Math.round(at(a, 0) / Math.LN2);
    const unit = rationalOf(Math.exp(at(a, 0) - power * Math.LN2));
    return exactRecurrence.expPastStart(exactly(a)).map((value) => nearestDouble(times(value, unit), power));
  },
  ln: (a: Series): number[] => nearest(exactRecurrence.lnPastStart(exactly(a))).map((value, k) => (k === 0 ? Math.log(at(a, 0)) : value)),
};

const coefficient = (random: Random): number => (random() < ZERO_SHARE ? 0 : (random() < 1 / 2 ? -1 : 1) * (1 / 2 + random()) * 10 ** pick(random, DECADES));
const seriesOf = (random: Random, length: number): number[] =>
  Array.from({ length }, () => Math.min(Number.MAX_VALUE, Math.max(-Number.MAX_VALUE, coefficient(random))));
const nonzeroStart = (series: number[], start: number): number[] => [start, ...series.slice(1)];

interface LostFrom {
  readonly firstLoss: number;
  readonly exact: readonly Rational[];
}

interface Case {
  readonly label: string;
  /** From the first coefficient a plain step lost digits for, a finite plain coefficient may be wrong, so the answer may
   *  stand in for it as the recurrence vouches against the exact coefficients. None when left out. */
  readonly lostFrom?: LostFrom;
  readonly answer: Series | null;
  readonly plain: number[];
  readonly reference: number[];
}

/** Where LN's plain steps first lose digits (past every coefficient when none does), with its exact coefficients. */
function lnLostFrom(a: number[]): LostFrom {
  const lost = firstLnLoss(a, plain.ln(a));
  return { firstLoss: lost < 0 ? Number.POSITIVE_INFINITY : lost, exact: exactRecurrence.lnPastStart(exactly(a)) };
}

/** One drawn case of one operation. */
function drawCase(random: Random): Case {
  const length = 2 + Math.floor(random() * (LONGEST - 1));
  const [a, b] = [seriesOf(random, length), seriesOf(random, length)];
  const operation = pick(random, ["multiply", "divide", "exp", "ln"] as const);
  if (operation === "multiply")
    return {
      label: `${JSON.stringify(a)} * ${JSON.stringify(b)}`,
      answer: multiplySeries(a, b),
      plain: plain.multiply(a, b),
      reference: references.multiply(a, b),
    };
  if (operation === "divide") {
    const divisor = nonzeroStart(b, at(b, 0) || 1);
    return {
      label: `${JSON.stringify(a)} / ${JSON.stringify(divisor)}`,
      answer: divideSeries(a, divisor),
      plain: plain.divide(a, divisor),
      reference: references.divide(a, divisor),
    };
  }
  if (operation === "exp") {
    const exponent = nonzeroStart(
      a.map((value) => Math.sign(value) * Math.min(Math.abs(value), 10 ** EXP_TERM_DECADE)),
      EXP_START_LEAST + random() * EXP_START_SPAN,
    );
    return { label: `exp ${JSON.stringify(exponent)}`, answer: expSeries(exponent), plain: plain.exp(exponent), reference: references.exp(exponent) };
  }
  const positive = nonzeroStart(a, Math.abs(at(a, 0)) || 1);
  return {
    label: `ln ${JSON.stringify(positive)}`,
    lostFrom: lnLostFrom(positive),
    answer: lnSeries(positive),
    plain: plain.ln(positive),
    reference: references.ln(positive),
  };
}

/** Whether a value meets a finite reference: within the tolerance of it, plus, below the normal numbers, a step of their grid. */
const meetsReference = (value: number, expected: number): boolean =>
  Number.isFinite(value) &&
  Number.isFinite(expected) &&
  Math.abs(value - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) + (isNormal(expected) ? 0 : Number.MIN_VALUE);

/** Whether a value may stand in for a lost plain coefficient as the recurrence vouches for one, judged exactly: 0 only
 *  where the coefficient is 0, else a normal number within its limit of itself of the coefficient. */
const vouchedFor = (value: number, exact: Rational): boolean => {
  if (value === 0) return exact.numerator === 0n;
  const allowed = times(rationalOf(SCALED_ERROR_LIMIT), absolute(rationalOf(value)));
  return isNormal(value) && atMostRational(absolute(minus(rationalOf(value), exact)), allowed);
};

/** Whether coefficient k may differ from the plain one: past the first loss, where the answer is vouched for. */
const mayReplace = (lostFrom: LostFrom | undefined, value: number, k: number): boolean =>
  lostFrom !== undefined && k >= lostFrom.firstLoss && vouchedFor(value, exactAt(lostFrom.exact, k));

/** Checks one case and says whether it recovered a coefficient the plain recurrence lost and the reference checks. */
function checkCase({ label, answer, plain: before, reference, lostFrom }: Case): boolean {
  assert.ok(answer !== null, `seed ${SEED}: ${label}`);
  return answer.reduce<boolean>((recovered, value, k) => {
    const old = at(before, k);
    const message = `seed ${SEED}: ${label} at k = ${k}: ${value}, plain ${old}, reference ${at(reference, k)}`;
    if (Number.isFinite(old)) {
      assert.ok(Object.is(value, old) || mayReplace(lostFrom, value, k), message);
      return recovered;
    }
    const expected = at(reference, k);
    if (!Number.isFinite(value) || !isNormal(expected)) return recovered;
    assert.ok(Math.abs(value - expected) <= RELATIVE_TOLERANCE * Math.abs(expected), message);
    return true;
  }, false);
}

describe("a series operation whose plain steps leave the number range", () => {
  it("keeps every coefficient the plain recurrence kept, and recovers others to the reference", () => {
    const recovered = { count: 0 };
    forTrials(SEED, TRIALS, (random) => {
      if (checkCase(drawCase(random))) recovered.count += 1;
    });
    assert.ok(recovered.count >= LEAST_RECOVERED_SHARE * TRIALS, `seed ${SEED}: only ${recovered.count} trials recovered a coefficient`);
  });

  // A reference worked on inputs scaled down by powers of two lost b₁·q₀ to underflow here, so it missed q₁ and
  // disagreed with this quotient at x⁵.
  it("recovers the quotient seed 997973 drew to the exact recurrence", () => {
    const a = [0.6618277875240892, 0, 0, -0.7504122192040086, 9.22725114505738e304, 1.417709167348221e-100];
    const b = [9.04454192146659e99, 1.4781434771139175e-100, -1.4860994599293918e300, 0, 1.1094553533475846e-100, 0];
    const [label, answer, reference] = [`${JSON.stringify(a)} / ${JSON.stringify(b)}`, divideSeries(a, b), references.divide(a, b)];
    assert.ok(checkCase({ label, answer, plain: plain.divide(a, b), reference }), label);
    const [fifth, expected] = [at(answer ?? [], 5), at(reference, 5)];
    assert.ok(Math.abs(fifth - expected) <= RELATIVE_TOLERANCE * Math.abs(expected), `${label} at k = 5: ${fifth}, reference ${expected}`);
  });

  // The plain l₂ underflowed to 0, so the plain l₆ lost the 2·l₂·a₄ term and kept a wrong finite value.
  it("takes the reference for the LN coefficient seed 476401 drew past a plain step that lost digits", () => {
    const a = [1.3546585154253989e100, -1.1160401541274041e-100, 0, 1.325350953033194e-100, -7.682232544757426e306, 9.003605849575252e-101, 0];
    const [label, answer, reference] = [`ln ${JSON.stringify(a)}`, lnSeries(a), references.ln(a)];
    const lostFrom = lnLostFrom(a);
    checkCase({ label, lostFrom, answer, plain: plain.ln(a), reference });
    const [sixth, expected, plainSixth] = [at(answer ?? [], 6), at(reference, 6), at(plain.ln(a), 6)];
    assert.ok(
      vouchedFor(sixth, exactAt(lostFrom.exact, 6)) && !meetsReference(plainSixth, expected),
      `${label} at k = 6: ${sixth}, plain ${plainSixth}, reference ${expected}`,
    );
  });

  it("rounds an exact reference once, where truncating it would make a false tie", () => {
    const justPastHalf = plus(plus(rationalOf(1), rationalOf(2 ** -53)), rationalOf(2 ** -70));
    assert.equal(nearestDouble(justPastHalf), 1 + Number.EPSILON);
    const halfMinimum = dividedBy(rationalOf(Number.MIN_VALUE), rationalOf(2));
    const justPastHalfMinimum = plus(halfMinimum, dividedBy(halfMinimum, rationalOf(2 ** 65)));
    assert.equal(nearestDouble(minus(rationalOf(0), justPastHalfMinimum)), -Number.MIN_VALUE);
  });

  const formulas: [string, number[]][] = [
    ["=TAYLOR(LAMBDA(x,1.5E308/(1E308+1.5E308*x)),0,1)", [1.5, -2.25]],
    ["=TAYLOR(LAMBDA(x,LN(1E308+1.5E308*x)),0,2)", [709.1962086421661, 1.5, -1.125]],
    ["=TAYLOR(LAMBDA(x,EXP(709+1.1*x^2)),0,2)", [8.218407461554972e307, 0, 9.04024820771047e307]],
    ["=TAYLOR(LAMBDA(x,(1E308+1.5E308*x)*(1.5-1.5*x)),0,1)", [1.5e308, 7.5e307]],
  ];
  formulas.forEach(([formula, expected]) => {
    it(`answers ${formula} with the coefficients mpmath gives`, () => {
      assert.deepEqual(spilledColumnBeside(formula, [[0]]), expected);
    });
  });
});

// a/b with b = 3 + 12x + 36x²: b₁q₁ + b₂q₀ cancel exactly for the exact q₀ = a₀/3, so q₂ = a₂/3, and the rounding of q₀
// alone leaves an error near 2^973 in the step that only a large enough a₂ outweighs.
const CANCELLING_DIVISOR = [3, 12, 36];

describe("a coefficient the scaled route cannot vouch for", () => {
  [1e290, 1e300, 1e306].forEach((last) => {
    it(`stays as the plain recurrence left it where cancellation can have taken its digits (a₂ = ${last})`, () => {
      const series = [1e308, 1e308, last];
      assert.deepEqual(divideSeries(series, CANCELLING_DIVISOR), plain.divide(series, CANCELLING_DIVISOR));
    });
  });

  it("is answered where the same error is small beside it", () => {
    [1.5e308, 2e306].forEach((last) => {
      const third = at(divideSeries([1e308, 1e308, last], CANCELLING_DIVISOR) ?? [], 2);
      assert.ok(Math.abs(third - last / 3) <= SCALED_ERROR_LIMIT * (last / 3), `a₂ = ${last}: q₂ = ${third}`);
    });
  });

  // Each is vouched for in scaled form but rounds to a subnormal or to 0 as a double, which can keep fewer digits than that.
  const belowNormal: [string, () => Series | null][] = [
    ["a product that cancels to 2^-1075", () => multiplySeries([1e308, 1e308, Number.MIN_VALUE], [0.5, -2, 2])],
    ["a quotient ending at 1e-16/1e308", () => divideSeries([1e308, 0, -1e308, 1e-16], [1e308, 0, 1e308, 0])],
    ["LN ending at 1e-16/1e308", () => lnSeries([1e308, 0, 1.5e308, 0, 0, 1e-16])],
  ];
  belowNormal.forEach(([label, answer]) => {
    it(`leaves ${label} as the plain recurrence did`, () => {
      const last = (answer() ?? []).at(-1);
      assert.ok(last !== undefined && Number.isNaN(last), `${label}: ${last}`);
    });
  });

  // x¹ = a₀·(−1e308) + 4 cancels thirty bits, so its one rounding leaves it wrong by about 2^-26 of itself (mpmath
  // 3.725290367081098e-9 against 3.725290298461914e-9); x² overflows in the plain sum and is exactly a₀.
  it("leaves the series as the plain recurrence left it beside a kept coefficient wrong by more than the limit", () => {
    const [series, other] = [
      [(4 * (1 - 2 ** -30)) / 1e308, 2, 1e308],
      [2, -1e308, 1],
    ];
    assert.deepEqual(multiplySeries(series, other), plain.multiply(series, other));
  });
});

describe("a coefficient the plain recurrence kept that the scaled route cannot vouch for", () => {
  // e^{a₀} is subnormal, so the kept x⁰ and x¹ hold few digits, and a later division would carry that loss up.
  it("leaves the series as the plain recurrence left it beside kept coefficients below the normal numbers", () => {
    const series = [-735.37, 3, 1e308];
    assert.deepEqual(expSeries(series), plain.exp(series));
  });

  // The quotient's q₁ is 0 as the scaled route's centre too, but its bound is not small beside it.
  it("leaves the series as the plain recurrence left it beside a kept coefficient whose bound is not small", () => {
    const [series, divisor] = [
      [1e308, 1e308, 1e308],
      [1, 1, 2],
    ];
    assert.deepEqual(divideSeries(series, divisor), plain.divide(series, divisor));
  });

  // The plain x¹ is the largest subnormal, within half a unit of its exact value, which rounds to the smallest normal.
  // The rule leaves every subnormal unvouched, this one accurate enough included. x² overflows in the plain sum.
  it("leaves the series as the plain recurrence left it beside a kept coefficient just below the normal numbers", () => {
    const d = Number.MIN_VALUE;
    const [series, other] = [
      [1.5, -d, -1e308],
      [1, 3002399751580331 * d, 1.5e308],
    ];
    assert.deepEqual(multiplySeries(series, other), plain.multiply(series, other));
  });

  // The kept x¹ is normal but off by 4097 units of the smallest subnormal, one more than the limit allows; the limit times
  // so small an answer would round up onto that grid. x² overflows in the plain sum.
  it("leaves the series as the plain recurrence left it beside a kept coefficient one unit past the limit", () => {
    const [series, other] = [
      [1.25006103515625, -4.55695122148043e-304, -1e308],
      [1, 3.6455610097781996e-304, 1.5e308],
    ];
    assert.deepEqual(multiplySeries(series, other), plain.multiply(series, other));
  });

  // e^{-746} is below the doubles, so the kept x¹ is 0 where the exact one is 10000·e^{-746}; dividing by 1E-320 would
  // show 0 for a linear coefficient near 1.04.
  it("leaves the whole series as #NUM! where a later division would carry up a kept 0", () => {
    const formula = "=TAYLOR(LAMBDA(x,EXP(-746+10000*x+1E308*x^2)/1E-320),0,2)";
    assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]);
  });

  // The plain x² is 0 where the exact one is 1 (2e16 + 1 − 2e16); x³ is ∞ − ∞, which the scaled route answers.
  it("leaves the whole series as #NUM! where it would show a kept coefficient the scaled route shows to be wrong", () => {
    const formula = "=TAYLOR(LAMBDA(x,(1E16+x-1E16*x^2+1E308*x^3)*(2+x+2*x^2-2E292*x^3)),0,3)";
    assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]);
  });

  // e^{-746} underflows, so the plain x¹ of the first EXP is 0 where the exact one is a normal 1.0382848095158283e-16.
  it("leaves the whole series as #NUM! where a kept 0 stands for a normal coefficient", () => {
    const formula = "=TAYLOR(LAMBDA(x,EXP(-746+1E308*x+1E308*x^2)-EXP(-746+1E308*x)),0,2)";
    assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]);
  });

  // As TAYLOR's answer no later step reads it, so the subnormal x² stands (mpmath, generate_taylor_exp_underflow_reference.py).
  it("answers EXP's coefficient that is subnormal as a double where EXP is the whole formula", () => {
    const answer = spilledColumnBeside("=TAYLOR(LAMBDA(x,EXP(-1454+1E308*x^2)),0,4)", [[0]]);
    assert.deepEqual(answer.slice(0, 4), [0, 0, 5e-324, 0]);
    assert.ok(Math.abs(Number(answer[4]) - 1.717091020173105e-16) <= SCALED_ERROR_LIMIT * 1.717091020173105e-16, `${answer[4]}`);
  });
});

describe("a coefficient whose plain neighbours overflow on the way to it", () => {
  // l₃ = 1/3 − a₂: the plain 2·l₂ overflows before the sum that would bring it back.
  it("answers LN's coefficient past an overflowing product", () => {
    const answer = at(lnSeries([1, 1, 1e308, 0]) ?? [], 3);
    assert.ok(Math.abs(answer - (1 / 3 - 1e308)) <= SCALED_ERROR_LIMIT * 1e308, `${answer}`);
  });

  // q₂ = a₀b₁²/b₀³, worked as (a₀/b₀)(b₁/b₀)(b₁/b₀) so no step leaves the doubles; the plain b₁q₁ overflows.
  it("answers a quotient's coefficient past an overflowing product", () => {
    const expected = (1e-100 / 1e100) * (1e308 / 1e100) * (1e308 / 1e100);
    const answer = at(divideSeries([1e-100, 0, 0], [1e100, 1e308, 0]) ?? [], 2);
    assert.ok(Math.abs(answer - expected) <= SCALED_ERROR_LIMIT * expected, `${answer}`);
  });
});

describe("a product whose terms overflow", () => {
  it("recovers the smallest normal number left by opposite terms that overflow", () => {
    assert.deepEqual(multiplySeries([1e308, 1e308, 2 ** -1022], [1, -2, 2]), [1e308, -1e308, 2 ** -1022]);
  });

  it("recovers an exact 0 from opposite terms that overflow", () => {
    assert.deepEqual(multiplySeries([2 ** 1022, 2 ** 1023], [2, -4]), [2 ** 1023, 0]);
  });

  it("leaves a coefficient that is itself past the largest double infinite", () => {
    assert.deepEqual(multiplySeries([2 ** 1023], [2]), [Number.POSITIVE_INFINITY]);
  });
});

describe("an input that is not finite", () => {
  [Number.NaN, Number.POSITIVE_INFINITY].forEach((tail) => {
    it(`leaves the plain recurrence's answer with ${tail} in the series`, () => {
      const series = [710, 0, tail];
      assert.deepEqual(expSeries(series), plain.exp(series));
      assert.deepEqual(multiplySeries([1e308, 1e308, tail], [2, 1, 0]), plain.multiply([1e308, 1e308, tail], [2, 1, 0]));
    });
  });
});

describe("the error bound of one step", () => {
  it("is no smaller than the error it bounds after its own rounding", () => {
    const step = boundedStep({ products: [[{ value: { mantissa: 0, exponent: 0 }, uncertainty: { mantissa: 1, exponent: 0 } }]], divisors: [3] });
    assert.ok(plainValue(step.uncertainty) > 1 / 3, `${plainValue(step.uncertainty)}`);
    const almostOne = 1 + Number.EPSILON;
    const product = boundedStep({ products: [[{ value: { mantissa: 0, exponent: 0 }, uncertainty: exact(almostOne).value }, exact(almostOne)]], divisors: [] });
    assert.ok(plainValue(product.uncertainty) > 1 + 2 * Number.EPSILON, `${plainValue(product.uncertainty)}`);
  });

  it("holds whatever form its helpers are given a value in", () => {
    const tinyForm = rounded({ mantissa: Number.MIN_VALUE, exponent: 1074 }, 2 ** -39);
    assert.deepEqual([plainValue(tinyForm.value), plainValue(tinyForm.uncertainty)], [1, 2 ** -39]);
    assert.ok(!withinLimit(boundedStep({ products: [[tinyForm], [exact(0.125)]], divisors: [] })));
    assert.ok(!withinLimit({ value: { mantissa: 2 ** 600, exponent: -600 }, uncertainty: { mantissa: 2 ** -600, exponent: 600 } }));
  });
});

describe("the form the bound helpers take their input in", () => {
  it("works a step at the ends of the supported range, and vouches for nothing past them or for a negative radius", () => {
    const none = { mantissa: 0, exponent: 0 };
    const at = (exponent: number): Bounded => ({ value: { mantissa: 1.5, exponent }, uncertainty: none });
    const ends = boundedStep({
      products: [[at(SUPPORTED_EXPONENT)], [at(-SUPPORTED_EXPONENT)], [at(SUPPORTED_EXPONENT), at(-SUPPORTED_EXPONENT)]],
      divisors: [],
    });
    assert.ok(withinLimit(ends));
    assert.ok(!withinLimit(boundedStep({ products: [[at(SUPPORTED_EXPONENT + 1)]], divisors: [] })));
    const negative = { value: { mantissa: 1, exponent: 0 }, uncertainty: { mantissa: -1, exponent: 0 } };
    assert.ok(!withinLimit(boundedStep({ products: [[negative], [{ value: none, uncertainty: { mantissa: 1, exponent: -60 } }]], divisors: [] })));
    assert.ok(!withinLimit(negative));
  });

  it("vouches for nothing given a product of more factors than a step has", () => {
    const none = { mantissa: 0, exponent: 0 };
    const factor = (exponent: number): Bounded => ({ value: { mantissa: 1, exponent }, uncertainty: none });
    const uncertainZero = { value: none, uncertainty: { mantissa: 1, exponent: 0 } };
    const long = [uncertainZero, ...Array.from({ length: 1100 }, () => exact(2 - Number.EPSILON))];
    assert.ok(!withinLimit(boundedStep({ products: [long, [factor(1100)]], divisors: [] })));
    const wide = Array.from({ length: 1025 }, () => factor(SUPPORTED_EXPONENT));
    assert.ok(!withinLimit(boundedStep({ products: [wide, [exact(1)]], divisors: [] })));
    assert.ok(withinLimit(boundedStep({ products: [[exact(2), exact(3), exact(5)]], divisors: [] })));
  });
});

describe("input outside the bound helpers' form", () => {
  it("vouches for nothing given divisions it does not bound", () => {
    const step = (divisors: number[]): Bounded => boundedStep({ products: [[exact(0)]], divisors });
    [[0, Number.POSITIVE_INFINITY], [Number.NaN, Number.POSITIVE_INFINITY], [Number.POSITIVE_INFINITY], [0], [2, 3, 5]].forEach((divisors) =>
      assert.ok(!withinLimit(step(divisors)), `${divisors}`),
    );
    assert.ok(withinLimit(boundedStep({ products: [[exact(6)]], divisors: [2, 3] })));
  });

  it("vouches for nothing given a rounding allowance that is no power of two", () => {
    const x = 1 + Number.EPSILON;
    assert.ok(!withinLimit(rounded(exact(x).value, x * 2 ** -41)));
    [0, -(2 ** -41), Number.NaN].forEach((rounding) => assert.ok(!withinLimit(rounded(exact(x).value, rounding)), `${rounding}`));
    assert.ok(withinLimit(rounded(exact(x).value, 2 ** -41)));
  });

  it("vouches for nothing given a value to round whose exponent is fractional or out of range", () => {
    const [mantissa, exponent] = [2 ** 1000, 2 ** -45];
    const fractional = rounded({ mantissa, exponent }, Number.EPSILON);
    assert.ok(!withinLimit(boundedStep({ products: [[fractional], [exact(-mantissa)], [exact(mantissa / 64)]], divisors: [] })));
    assert.ok(!withinLimit(rounded({ mantissa: 0.5, exponent: SUPPORTED_EXPONENT + 1 }, Number.EPSILON)));
  });

  it("vouches for nothing given exponents outside the supported range", () => {
    const far = Number.MAX_SAFE_INTEGER;
    const [big, small] = [
      { mantissa: 4, exponent: far },
      { mantissa: 1, exponent: -far },
    ];
    const none = { mantissa: 0, exponent: 0 };
    assert.ok(
      !withinLimit(
        boundedStep({
          products: [
            [
              { value: big, uncertainty: none },
              { value: small, uncertainty: none },
            ],
          ],
          divisors: [],
        }),
      ),
    );
    assert.ok(!withinLimit({ value: big, uncertainty: none }));
  });
});

describe("the bound of uncertain or small factors", () => {
  it("bounds two uncertain zeros multiplied together", () => {
    const zero = { value: { mantissa: 0, exponent: 0 }, uncertainty: { mantissa: 1, exponent: 0 } };
    const step = boundedStep({ products: [[zero, zero]], divisors: [] });
    assert.ok(plainValue(step.uncertainty) >= 1 && !withinLimit(step), JSON.stringify(step));
  });

  it("keeps the digits of an uncertainty given with its mantissa below the normal numbers", () => {
    const [c, r] = [1.25 * 2 ** 100, 1.125 * 2 ** -934];
    const tiny = { value: exact(1).value, uncertainty: { mantissa: Number.MIN_VALUE, exponent: 0 } };
    const step = boundedStep({ products: [[tiny, exact(c)], [exact(-c)], [exact(r)]], divisors: [] });
    assert.ok(!withinLimit(step), JSON.stringify(step));
  });

  it("keeps the digits of an uncertainty below the normal numbers", () => {
    // (1 ± 2^-1074)·c − c + r: the error may be 1.25·2^-974, over the limit beside r = 1.125·2^-934.
    const [c, r] = [1.25 * 2 ** 100, 1.125 * 2 ** -934];
    const step = boundedStep({ products: [[rounded(exact(1).value, Number.MIN_VALUE), exact(c)], [exact(-c)], [exact(r)]], divisors: [] });
    assert.ok(!withinLimit(step), JSON.stringify(step));
  });
});

describe("EXP of a start whose power is no normal number", () => {
  it("answers a coefficient where e^{a₀} is normal, and leaves the series where it is not", () => {
    // x² = e^{a₀}·(a₂ + a₁²/2) is normal (mpmath 14789.514815639656757), but the plain 2·a₂ overflows.
    const normal = at(expSeries([-700, 1e154, 1e308]), 2);
    assert.ok(Math.abs(normal - 14789.514815639657) <= SCALED_ERROR_LIMIT * 14789.514815639657, `${normal}`);
    [-720, -2047].forEach((start) => assert.deepEqual(expSeries([start, 1e154, 1e308]), plain.exp([start, 1e154, 1e308])));
  });

  // e^{-1e7} is past what the exact reduction holds, so the scaled start would read as an exact 0.
  it("leaves a start far past the doubles to the plain recurrence", () => {
    assert.deepEqual(expSeries([-1e7, 0, 1e308]), [0, 0, Number.NaN]);
  });

  // x²'s two products cancel down to the rounding e^{a₀} carries, which only EXP_ROUNDING's allowance bounds.
  it("leaves a coefficient whose bound rests on the rounding of e^{a₀}", () => {
    const series = [-1, 1.25 * 2 ** 512, -1.5625 * (1 - 2 ** -9) * 2 ** 1023];
    assert.deepEqual(expSeries(series), plain.exp(series));
  });

  [1e4, 1e6, 1e7, 1e300, -1e4, -1e7, -1e300].forEach((start) => {
    it(`keeps the plain recurrence's answer at a₀ = ${start}`, () => {
      const series = [start, 1e200, 1];
      assert.deepEqual(expSeries(series), plain.exp(series));
    });
  });
});
