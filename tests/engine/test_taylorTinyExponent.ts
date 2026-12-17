/**
 * A power with a tiny exponent r: where the plain recurrence's weights (r + 1)·j − k are off r·j + (j − k) by more than
 * the limit of a step's terms' sizes (1 + 1.2e-16 is 1.0000000000000002, which keeps none of r's digits), the scaled
 * route answers,
 * each weight rounded once. Checked against the closed form of (A + B·x)^r, whose factors (r − (k − 1))/k each keep their
 * precision, at every coefficient that is a normal number, whatever the others are. Rerun with TAYLOR_TINY_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { powerSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_TINY_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2_000;
const ORDER = 6;
const RELATIVE_TOLERANCE = 1e-13;
// Below this a coefficient is subnormal and holds fewer digits than a relative bound allows.
const SMALLEST_NORMAL = 2.2250738585072014e-308;
// Trials whose series holds a subnormal coefficient beside normal ones, the shape that once sent all of it to the plain route.
const LEAST_MIXED_SHARE = 0.02;
const TINY_EXPONENTS = [1e-300, 1e-200, 1e-100, 1e-30, 1e-17, 1.2e-16, 1e-15];

/** The product of `factors` with its power of two kept apart, so no partial product underflows or overflows; each step
 *  rounds as an ordinary product does, which is close enough for a normal result. */
function scaledProduct(factors: readonly number[]): number {
  const [mantissa, exponent] = factors.reduce<[number, number]>(
    ([m, e], factor) => {
      const product = m * factor;
      if (product === 0) return [0, 0];
      const shift = Math.floor(Math.log2(Math.abs(product)));
      return [product / 2 ** shift, e + shift];
    },
    [1, 0],
  );
  const half = Math.floor(exponent / 2);
  return mantissa * 2 ** half * 2 ** (exponent - half);
}

/** The coefficients of (A + B·x)^r: A^r · C(r, k) · (B/A)^k, each formed from its factors rather than from the one
 *  before, which may have left the normal numbers. */
const closedForm = (start: number, slope: number, r: number): number[] =>
  Array.from({ length: ORDER }, (_, k) =>
    scaledProduct([start ** r, ...Array.from({ length: k }, (_unused, i) => (r - i) / (i + 1)), ...Array<number>(k).fill(slope / start)]),
  );

const isSubnormal = (value: number): boolean => value !== 0 && Math.abs(value) < SMALLEST_NORMAL;

const assertClose = (actual: number | undefined, expected: number, label: string): void => {
  if (Math.abs(expected) < SMALLEST_NORMAL) return;
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected),
    `${label}: ${String(actual)}, expected ${expected}`,
  );
};

describe("a power with a tiny exponent keeps it in every coefficient", () => {
  it("(1 + x)^1.2E-16 has slope 1.2E-16, and (1 + x + x²)^1.2E-16 a second coefficient r(r+1)/2", () => {
    assert.deepEqual(powerSeries([1, 1], 1.2e-16), [1, 1.2e-16]);
    assertClose(powerSeries([1, 1, 1], 1.2e-16)?.[2], (1.2e-16 * (1.2e-16 + 1)) / 2, "k = 2");
  });

  it("TAYLOR of (1 + x)^r for a tiny r answers r as its slope", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(1+x)^1.2E-16),0,1)", [[""]]).slice(0, 2), [1, 1.2e-16]);
  });

  it("keeps an exponent one ulp above 1, whose weight r·1 + (1 − 2) is 2^-52 where (r + 1)·1 − 2 rounded to 0", () => {
    // mpmath at 2000 bits from the inputs as doubles; main answered #NUM!.
    const expected = [1.0000000000000511e100, 1.0000000000000514e167, 1.1102230246252136e218, -3.700743415417378e284];
    const answers = spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E100+1E167*x+1E210*x^3)^(1+2^(-52))),0,3)", [[0]]);
    expected.forEach((value, k) => assertClose(Number(answers[k]), value, `k = ${k}`));
  });

  it("answers the coefficients of a tiny power of a start near the largest double, where main answered 0", () => {
    // mpmath at 2000 bits from the inputs as doubles.
    const expected = [1.000000000000007, 1.0000000000000072e-17, 5.000000000000036e-18];
    const answers = spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E308+1E308*x+1E308*x^2)^1E-17),0,2)", [[0]]);
    expected.forEach((value, k) => assertClose(Number(answers[k]), value, `k = ${k}`));
  });
});

// Each lost a weight, and in each main's answer at some order, plain or past another loss, lies outside the scaled
// route's bound, at times at an order that reads no lost weight: the weight check bounds a step's own error, not what it carries
// forward. All are mpmath's values at 2000 bits from the inputs as doubles, within an ulp; main's are given where they
// were a number.
describe("where a weight is lost, an order outside the scaled route's bound takes the vouched answer", () => {
  it("answers x³ of (6E307 + 1E308·x² + 6E307·x³)^1E-17, where 3·a0 overflows (main: 0, then NaN)", () => {
    assert.deepEqual(
      powerSeries([6e307, 0, 1e308, 6e307, 0], 1e-17),
      [1.000000000000007, 0, 1.6666666666666788e-17, 1.0000000000000072e-17, -1.388888888888899e-17],
    );
  });
  it("answers r·a0^r at both x² and x³ of (6E307 + 6E307·x² + 6E307·x³)^1E-17, so (1 − x)·a^r cancels at x³", () => {
    assert.deepEqual(powerSeries([6e307, 0, 6e307, 6e307], 1e-17), [1.000000000000007, 0, 1.0000000000000072e-17, 1.0000000000000072e-17]);
  });
  it("answers 0 at x⁶ of (4E307 + 1E308·x⁴)^1E-17, where the plain product (−2·1E308)·0 is NaN", () => {
    assert.deepEqual(powerSeries([4e307, 0, 0, 0, 1e308, 0, 0], 1e-17)?.slice(4), [2.5000000000000178e-17, 0, 0]);
  });
  it("answers x⁵ and x⁶ of (4E307 + 1E308·x⁴ + 1E307·x⁵)^7.6E-7, where x⁵ over an overflowed 5·a0 is a false 0", () => {
    assert.deepEqual(powerSeries([4e307, 0, 0, 0, 1e308, 1e307, 0], 7.6e-7)?.slice(5), [1.901023031521979e-7, 0]);
  });
  it("answers equal x³ to x⁵ of (5E307 + 1E307·x³ + 1E307·x⁴ + 1E307·x⁵)^7.6E-7, where main's x⁴ and x⁵ are 0", () => {
    assert.deepEqual(powerSeries([5e307, 0, 0, 1e307, 1e307, 1e307], 7.6e-7)?.slice(3), [1.5208186831318315e-7, 1.5208186831318315e-7, 1.5208186831318315e-7]);
  });
  it("answers orders 6 to 8 of (1E-200 + 1E-100·x³ + 1E-124·x⁷ + 1E-124·x⁸)^(1+2^-52), main's about a third off", () => {
    const series = powerSeries([1e-200, 0, 0, 1e-100, 0, 0, 0, 1e-124, 1e-124], 1 + 2 ** -52);
    assert.deepEqual(series?.slice(6), [1.1102230246250434e-16, 9.999999999998981e-125, 9.99999999999898e-125]);
  });
  it("answers a finite x³ of (1E-10 + 1E-10·x² + 1.1905666490092216E304·x³)^1.51E-6, where main's quotient overflows", () => {
    assert.deepEqual(powerSeries([1e-10, 0, 1e-10, 1.1905666490092216e304], 1.51e-6)?.slice(3), [1.7976931348619559e308]);
  });
  it("answers equal normal x⁷ and x⁸ of (1E200 + c·x⁷ + c·x⁸)^0.00005916, where main's x⁸ is subnormal", () => {
    const c = 3.66002680525731e-104;
    assert.deepEqual(powerSeries([1e200, 0, 0, 0, 0, 0, 0, c, c], 0.00005916)?.slice(7), [2.2250738585074227e-308, 2.2250738585074227e-308]);
  });
  it("answers x⁷ and x⁸ of (1 + x³ + x⁵ + 0.875049009·x⁷ + 1.875·x⁸)^0.000049009 an ulp apart, as mpmath does", () => {
    const series = powerSeries([1, 0, 0, 1, 0, 1, 0, 0.875049009, 1.875], 0.000049009);
    assert.deepEqual(series?.slice(7), [0.000042885276882081004, 0.000042885276882081]);
  });
});

describe("an order keeps main's answer where it lies within the scaled route's bound", () => {
  it("answers by the plain recurrence, as main does, wherever its weights are within the limit of the exact ones", () => {
    // (1 + B·x^j + C·x^(2j))^r, whose x^(2j) coefficient r·(C + (r − 1)·B²/2) is exact from fractions.
    const at2j = (j: number, r: number, b: number, c: number): number | undefined =>
      powerSeries(
        Array.from({ length: 2 * j + 1 }, (_, k) => (k === 0 ? 1 : k === j ? b : k === 2 * j ? c : 0)),
        r,
      )?.[2 * j];
    assert.ok(at2j(3, -0.26, 2 ** 50, 0.63 * 2 ** 100) === 0);
    assert.equal(at2j(3, -0.26, 2 ** 50, 0.63 * 2 ** 100 + 100 * 2 ** 48), -7318349394477056);
    assert.ok(at2j(5, 2 ** 51 - 30, 1, -(2 ** 51 - 31) / 2) === 0);
    assert.ok(at2j(7, 0.14, 2 ** 50, 0.43 * 2 ** 100) === 0);
    // The exact −4472074429978949199 cancels below the rounding of its terms; the sign is main's, which forming the weight as r·j + (j − k) lost.
    assert.ok((at2j(15, -9007199254741086, 33, 4904419994206522368) ?? 0) < 0);
  });

  it("takes the scaled route, each weight rounded once, once the plain weights are off by more than the limit", () => {
    // r·3 + (3 − 6) is 3·2^-52, which (r + 1)·3 − 6 rounds to 0 and r·3 + (3 − 6) to 4·2^-52; exact: r(r − 1)·2^99.
    assertClose(powerSeries([1, 0, 0, 2 ** 50, 0, 0, 0], 1 + 2 ** -52)?.[6], 140737488355328.03, "one term at x^6");
    // A weight is lost here, but main's answer lies within the scaled route's bound and stands; close to the exact one.
    assertClose(powerSeries([1, 1, 0, 1, 0, 1, -0.5, -3.45], 0.000100001)?.[7], 0.000019226575403433913, "x^7");
    // Plain coefficients carried into a scaled step lost digits here; its weights stay within the step's own rounding.
    assertClose(powerSeries([1, 1, 0, 0.054], 0.0000300058)?.[3], 0.000011621796363819123, "x^3");
    // (r + 1)·1 − 2 rounds to 0 for r·1 − 1 = 2^-52: the x² coefficient, 0 on main, is r(r − 1)/2·1.3², from fractions.
    assertClose(powerSeries([1, 1.3, 0, 0.3661666666666667], 1 + 2 ** -52)?.[2], 1.876276911616515e-16, "x^2");
  });

  it("answers as main does where weights rounded as an ordinary exponent's stay within the step's own rounding", () => {
    // A step that cancels is no reason to leave the plain route: these are main's answers, bit for bit.
    assert.equal(powerSeries([1, 3.4, 5.7280956000000005], 0.005)?.[2], -0.00011502199999999588);
    assert.equal(powerSeries([1, 1.5516025371560476, 1.9273347475755516], 0.0001839667864698764)?.[2], 0.00013315901934267665);
    // A weight lost at order 9 (exponent 2 + 2^-51, only j = 3 there) leaves order 8, judged kept, as main answers it.
    const nearTwo = powerSeries([1, 0, 0, 1, 3.09, 0, 0, 0, -4.75, 0], 2 + 2 ** -51);
    assert.equal(nearTwo?.[8], 0.04810000000000336);
    assert.equal(nearTwo?.[9], 1.4802973661668763e-16); // exact fractions; main 1.9737298215558357e-16
    // Order 10's answer, past the order-9 loss, lies within the scaled route's bound and is main's.
    const pastLost = powerSeries([1, 0, 0, 1, 0, 3.13, 0, 0, 0, 0, -4.869], 2 + 2 ** -51);
    assert.deepEqual([pastLost?.[9], pastLost?.[10]], [1.4802973661668763e-16, 0.05890000000000413]);
    // Order 8 lost a weight (main 0; exact 1.110223024625159e-16), and orders 9 and 10 read it, but main's answers to
    // them lie within the scaled route's bound, so they stand: both correctly rounded or closer than the scaled ones.
    const near7 = (a9: number, a10: number) => powerSeries([1, 1, 0, 0, 0, 0, 0, 0, 0, a9, a10], 7 + 2 ** -50);
    assertClose(near7(10.7, -62.916000000000004)?.[8], 1.110223024625159e-16, "x^8");
    assert.equal(near7(10.7, -62.916000000000004)?.[10], 8.98800000000001);
    assert.equal(near7(2.9, -17.330399999999997)?.[10], 0.48720000000002983); // exact rounds to …3283
    // A weight that rounds to 0 at order 2 (main 0); order 3, correctly rounded on main, lies within the bound and stays.
    assert.equal(powerSeries([1, 1.3, 0, 0.3661666666666667], 1 + 2 ** -52)?.[3], 0.3661666666666667);
    const late = Array.from({ length: 51 }, (_, k) => (k === 0 || k === 25 ? 1 : k === 50 ? 0.35 : 0));
    assert.equal(powerSeries(late, 0.3)?.[50], 0);
  });
});

describe("a coefficient below the normal numbers leaves the others to the scaled route", () => {
  // mpmath at 4000 bits from the inputs as doubles; main answered 0 at x and every order after.
  it("answers x of (1E-100 + 1.2347E-320·x)^0.3 with two zero orders after it, as with none", () => {
    const expected = [1.0000000000000025e-30, 3.704010146871835e-251];
    expected.forEach((value, k) => assertClose(powerSeries([1e-100, 1.2347e-320, 0, 0], 0.3)?.[k], value, `k = ${k}`));
    expected.forEach((value, k) => assertClose(powerSeries([1e-100, 1.2347e-320], 0.3)?.[k], value, `alone k = ${k}`));
  });

  it("keeps the plain answer at a subnormal order where a lost weight sends the others to the scaled route", () => {
    // Weight 2^-52 at x², lost in (r + 1)·2 − 2; x's scaled 1.6296927674613E-311 is subnormal, so the plain value stands
    // there, and x² is mpmath's (4000 bits from the inputs as doubles), where main answered 2.2204460492503387E-16.
    const series = powerSeries([2 ** 100, 2 ** -880, 2 ** 100], 3 * 2 ** -54);
    assert.equal(series?.[1], 2.1729236899484e-311);
    assertClose(series?.[2], 1.665334536937754e-16, "x²");
  });

  it("answers the normal orders of a tiny power whose x⁴ and x⁵ are subnormal, each order judged alone", () => {
    const expected = [1, 1.1706366342512813e-302, -6.741680765817343e-305, 5.176699950366261e-307];
    const series = powerSeries([1.1617594790877775e-9, 1.3381114695221186e-11, 0, 0, 0, 0], 1.0163564376998694e-300);
    expected.forEach((value, k) => assertClose(series?.[k], value, `k = ${k}`));
  });
});

describe("the weight check works where the plain products leave the normal numbers", () => {
  it("measures a weight's distance where its products underflow, and judges no step on the plain answers after one that overflowed", () => {
    // Weight 0 for r·1 + 0 = r, times a_1·p_0 = 1E-300: the distance it makes lies below the smallest double; mpmath.
    assertClose(powerSeries([1e-100, 1e-300], 1e-30)?.[1], 1e-230, "1E-30 power");
    assertClose(powerSeries([1e-100, 1e-310], 1e-17)?.[1], 9.999999999999947e-228, "a subnormal term");
    // p_4 overflows, so step 6's sum is not a number; the plain prefix stands, x³ correctly rounded as on main.
    assert.equal(powerSeries([1, 0.2, 1.1, 0.1, 2.5e307, 0, 0], 2)?.[3], 0.6400000000000001);
    // The plain sum overflows at step 3, which takes the scaled route on main too; the steps before it, whose weights are
    // not judged by the sums after it, keep main's plain answers (within a few rounding units of the exact ones).
    const nearLargest = powerSeries([5.272054970264435e300, 4.164882980287075e142, 5.632128238677979e189, 1.3358519077301025e301], 0.1);
    assert.deepEqual(nearLargest?.slice(1, 3), [9.328694412048352e-130, 1.2615097105194898e-82]);
    const overflowing = [6.574364900588989e305, 5.992916643619536e-107, -2.0269804000854493e-170, -2.361191391944885e156, 1.2659386396408081e306];
    assert.equal(powerSeries(overflowing, 2 / 3)?.[1], 4.594755182135657e-209);
    // Main's answers at orders 1 to 3, before the overflow; a weight check run past it marked them lost.
    const pastLoss = [
      9.991564750671387e306, 5.770556449890136e274, 1.4349780082702637e307, 5.659777641296386e27, -2.625744819641113e121, -2.1699326038360596e61,
      -2.65010404586792e271,
    ];
    assert.deepEqual(powerSeries(pastLoss, 1 / 3)?.slice(1, 4), [4.146427736865944e69, 1.0311020552268836e102, -3.970037235582248e69]);
    // Main's answer at order 5, past an overflow; a weight check run there marked it lost and moved it.
    const judgedPast = [
      7.960500717163085e306, 1.2229557037353515e180, 1.1148853302001954e-103, 1.220108985900879e307, -2.968843460083008e105, -11115.93723297119,
    ];
    assert.equal(powerSeries(judgedPast, 1 / 3)?.[5], 1.3375764818177386e-152);
  });

  it(`matches the closed form of (A + B·x)^r (TAYLOR_TINY_SEED=${SEED})`, () => {
    const mixed = { count: 0 };
    forTrials(SEED, TRIALS, (random) => {
      const start = (0.5 + random() * 1.5) * 10 ** Math.floor((random() - 0.5) * 20);
      const slope = (random() - 0.5) * 10 ** Math.floor((random() - 0.5) * 20);
      const r = pick(random, [-1, 1]) * pick(random, TINY_EXPONENTS) * (1 + random());
      const expected = closedForm(start, slope, r);
      if (expected.some(isSubnormal) && expected.some((value) => !isSubnormal(value) && value !== 0)) mixed.count += 1;
      const series = powerSeries([start, slope, 0, 0, 0, 0], r);
      const label = `(${start} + ${slope}·x)^${r} (TAYLOR_TINY_SEED=${SEED})`;
      expected.forEach((value, k) => assertClose(series?.[k], value, `${label} k = ${k}`));
    });
    assert.ok(mixed.count >= TRIALS * LEAST_MIXED_SHARE, `only ${mixed.count} of ${TRIALS} trials mixed subnormal and normal coefficients`);
  });
});
