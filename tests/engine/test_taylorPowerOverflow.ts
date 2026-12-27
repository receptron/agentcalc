/**
 * A power of a series whose start is near the largest double: a_j·p_{k−j} and k·a_0 overflow there while the
 * coefficient p_k does not, which once made TAYLOR answer 0 or #NUM!; so does a start whose power leaves the normal
 * numbers. Near the smallest normal double a_j·p_{k−j} underflows instead, which once answered 0. Checked against the
 * closed form of (A + B·x)^r, and against tests/tools/generate_taylor_power_reference.py (mpmath from the inputs as
 * doubles), whose values a series that takes the exact route answers correctly rounded. Rerun with
 * TAYLOR_POWER_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { powerSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_POWER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 5_000;
const ORDER = 6;
const NEAR_LARGEST_DECADE = 300;
const LARGEST_DECADE = Math.log10(Number.MAX_VALUE);
// r is 0.1 to 0.9 in size: A^r near the largest double stays normal, and r stays clear of the integers where the
// recurrence's weight (r + 1)·j − k cancels.
const EXPONENT_LEAST = 0.1;
const EXPONENT_SPAN = 0.8;
// Below this a coefficient is subnormal and holds fewer digits than a relative bound allows.
const SMALLEST_NORMAL = 2.2250738585072014e-308;
const RELATIVE_TOLERANCE = 1e-13;

/** The coefficients of (A + B·x)^r: A^r · C(r, k) · (B/A)^k. */
const closedForm = (start: number, slope: number, r: number): number[] =>
  Array.from({ length: ORDER }, (_, k) => k).reduce<number[]>((built, k) => {
    built.push(k === 0 ? start ** r : (built[k - 1] ?? 0) * ((r - k + 1) / k) * (slope / start));
    return built;
  }, []);

const nearLargest = (random: Random): number => 10 ** (NEAR_LARGEST_DECADE + random() * (LARGEST_DECADE - NEAR_LARGEST_DECADE));
const nearSmallest = (random: Random): number => 10 ** -(NEAR_LARGEST_DECADE + random() * (LARGEST_DECADE - NEAR_LARGEST_DECADE));

/** Each coefficient of (start + slope·x)^r that is a normal number agrees with the closed form. */
function matchesClosedForm(start: number, slope: number, r: number): void {
  const answer = powerSeries([start, slope, ...Array.from({ length: ORDER - 2 }, () => 0)], r);
  const label = `seed ${SEED}: (${start} + ${slope}x)^${r} = ${JSON.stringify(answer)}`;
  assert.ok(answer !== null, label);
  closedForm(start, slope, r).forEach(
    (value, k) =>
      Math.abs(value) < SMALLEST_NORMAL || assert.ok(Math.abs((answer[k] ?? NaN) - value) <= RELATIVE_TOLERANCE * Math.abs(value), `${label}, k = ${k}`),
  );
}

const randomExponent = (random: Random): number => (random() < 0.5 ? -1 : 1) * (EXPONENT_LEAST + random() * EXPONENT_SPAN);

describe(`powers of a series starting near the largest double (seed ${SEED})`, () => {
  it("match the closed form of (A + B·x)^r", () => {
    forTrials(SEED, TRIALS, (random) => {
      const start = nearLargest(random);
      matchesClosedForm(start, start * (2 * random() - 1), randomExponent(random));
    });
  });

  it("match the closed form where the start is near the smallest normal double instead", () => {
    // A series with a nonzero coefficient below the normal numbers is left as the plain recurrence answers it whole,
    // so only series whose every coefficient is 0 or normal are drawn.
    forTrials(SEED + 1, TRIALS, (random) => {
      const [start, r] = [nearSmallest(random), randomExponent(random)];
      const slope = start * (2 * random() - 1);
      const allNormal = closedForm(start, slope, r).every((value) => value === 0 || Math.abs(value) >= SMALLEST_NORMAL);
      if (allNormal) matchesClosedForm(start, slope, r);
    });
  });

  it("answers TAYLOR's coefficients where they once came back 0 or #NUM!", () => {
    const acosh = spilledColumnBeside("=TAYLOR(LAMBDA(x, ACOSH(1E154+1E153*x)), 0, 3)", [[0]]);
    assert.ok(Math.abs(Number(acosh[3]) - 1 / 3000) <= RELATIVE_TOLERANCE / 3000, `${JSON.stringify(acosh)}`);
    const root = spilledColumnBeside("=TAYLOR(LAMBDA(x, SQRT(1E308+1E307*x)), 0, 3)", [[0]]);
    [1e154, 5e152, -1.25e151, 6.25e149].forEach((value, k) =>
      assert.ok(Math.abs(Number(root[k]) - value) <= RELATIVE_TOLERANCE * Math.abs(value), `${JSON.stringify(root)}`),
    );
  });
});

describe("the exact route of a power's recurrence", () => {
  it("keeps a coefficient that is a normal number where only k·a_0, a product or the weight (r+1)·j leaves the range", () => {
    const cases: [readonly number[], number, number, number][] = [
      [[1e308, 0, 3e-16], 0.5, 2, 1.5e-170],
      [[1e308, 0, 1e-16], 0.5, 2, 5e-171],
      [[1, 0, 1e-308], 1e308, 2, 1],
      [[1e308, 0, 1e308], 1.2e-16, 2, 1.2000000000001021e-16],
      [[1e308, 0, 1e308], 0.9999, 2, 9.314436115620576e307],
    ];
    cases.forEach(([series, r, k, expected]) => {
      const answer = powerSeries(series, r)?.[k];
      assert.ok(
        answer !== undefined && Math.abs(answer - expected) <= RELATIVE_TOLERANCE * Math.abs(expected),
        `(${series.join(", ")})^${r}: p_${k} = ${answer}`,
      );
    });
  });

  it("takes the exact route past a start whose power is subnormal, kept to few digits, and not formed exactly", () => {
    // generate_taylor_power_underflow_reference.py; main scaled the subnormal p₀'s rounding into x and x².
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(0.75+x)^2500),0,2)", [[0]]), [4.4994401489e-313, 1.49981338297116e-309, 2.4986890960299544e-306]);
  });

  it("leaves the plain answer where the exact route is not taken", () => {
    // Their radicand's x overflows; the inverse function's exact route answers ln(2E154) + ln(1 + x).
    ["ACOSH", "ASINH"].forEach((name) =>
      assert.deepEqual(spilledColumnBeside(`=TAYLOR(LAMBDA(x, ${name}(1E154+1E154*x)), 0, 2)`, [[0]]), [355.291251501643, 1, -0.5]),
    );
  });

  it("keeps an exact zero and the identity power on the exact route", () => {
    assert.equal(powerSeries([1e55, 1e60, 0, 0, 0, 0, 0], 5)?.[6], 0);
    assert.deepEqual(powerSeries([1, 1e155, 1.1e155, 0], 1), [1, 1e155, 1.1e155, 0]);
    assert.deepEqual(powerSeries([1e308, 1.1e307, 2e307, 0], 1), [1e308, 1.1e307, 2e307, 0]);
  });

  it("answers every coefficient correctly rounded where cancellation once left the plain recurrence's #NUM!", () => {
    // Each cancels, or rounds an earlier coefficient before a later step overflows (main: 8192 at x⁴ of the
    // fifth, 1.26E132 at x³ of the sixth, then #NUM!).
    const formulas: [string, number[]][] = [
      ["=TAYLOR(LAMBDA(x,(1+1E154*x+1E-150*x^2)^2),0,5)", [1.0, 2e154, 1e308, 20000.0, 1e-300, 0.0]],
      ["=TAYLOR(LAMBDA(x,(1+1E154*x+x^2)^2),0,4)", [1.0, 2e154, 1e308, 2e154, 1.0]],
      ["=TAYLOR(LAMBDA(x,SQRT(2^501*(1+5*2^258*x+25*2^514*x^2+x^3))),0,3)", [2.558667859608254e75, 2.962734971284118e153, 0.0, 1.279333929804127e75]],
      [
        "=TAYLOR(LAMBDA(x,SQRT(2^500+2^630*(1+2^(-30))*x+2^758*(1+2^(-29))*x^2+2^780*x^3)),0,3)",
        [1.8092513943330656e75, 1.2313126947840768e114, -3.6341936214780345e134, 2.473304017034507e173],
      ],
      ["=TAYLOR(LAMBDA(x,(1+1E20*x+1E-20*x^2+2E307*x^5)^2),0,5)", [1.0, 2e20, 1e40, 2.0, 1e-40, 4e307]],
      ["=TAYLOR(LAMBDA(x,(3+0.1*x+1E150*x^2+x^3+1E308*x^4)^1),0,4)", [3.0, 0.1, 1e150, 1.0, 1e308]],
    ];
    formulas.forEach(([formula, expected]) => assert.deepEqual(spilledColumnBeside(formula, [[0]]), expected, formula));

    // A coefficient below the normal numbers is rounded once, from the exact value (main: 0).
    assert.deepEqual(powerSeries([2 ** 1023, 0, 1.4052341443621771e-169], 0.5), [9.480751908109177e153, 0, 5e-324]);
    // A coefficient past the largest number is Infinity, and x³, exactly 2·a_3·a_0 + 2·a_1·a_2 = 2, is answered.
    assert.deepEqual(powerSeries([1, 1e155, 0, 1], 2), [1, 2e155, Infinity, 2]);
    // x³ is 2E310 itself, where main answered NaN (0 times an earlier non-finite coefficient).
    assert.equal(powerSeries([1, 1e155, 1e155, 0], 2)?.[3], Infinity);
    assert.deepEqual(powerSeries([1e308, 0, 1e308, 1e-200], 0.5), [1e154, 0.0, 5e153, 0.0]);
    // (1000 + 1E102·x + 1E-100·x²)³: the x⁴ coefficient 3·a_1²·a_2 + 3·a_0·a_2² is answered.
    const cube = powerSeries([1000, 1e102, 1e-100, 0, 0], 3);
    assert.ok(cube !== null && Math.abs((cube[4] ?? 0) - 3e104) <= RELATIVE_TOLERANCE * 3e104, JSON.stringify(cube));
  });

  it("answers ACOSH and ASINH of a quadratic whose reciprocal root's quadratic term cancels", () => {
    // −0.000666666666666666676 at 100 digits; the reciprocal root's quadratic term cancels.
    ["ACOSH", "ASINH"].forEach((name) => {
      const spill = spilledColumnBeside(`=TAYLOR(LAMBDA(x,${name}(1E154+1E153*x+1E152*x^2)),0,3)`, [[0]]);
      assert.ok(Math.abs(Number(spill[3]) + 1 / 1500) <= RELATIVE_TOLERANCE / 1500, `${name}: ${JSON.stringify(spill)}`);
    });
  });

  it("keeps the plain recurrence's rounding at an ordinary start", () => {
    assert.equal(powerSeries([3, 3], 0.5)?.[1], 0.8660254037844387);
  });
});

describe("the cases the exact route answers that the scaled one left wrong", () => {
  // Main's answers: #257's x² was 0 (2·a_0 overflowed); #253's x⁴ was about 900 ulp off (the weight r·j + j − k lost
  // r's last digit), as was the x¹ of its comment's case.
  it("answers the cases of #257 and #253 correctly rounded", () => {
    assert.deepEqual(powerSeries([1e308, 1e308, 5.1e307], 0.001), [2.032357010936222, 0.002032357010936222, 2.13397486148304e-5]);
    const issue253 = powerSeries([1, 1, 0, 7 / 256, 1 / 8192], 1 + 2 ** -52);
    assert.deepEqual(issue253, [1.0, 1.0000000000000002, 1.1102230246251568e-16, 0.02734374999999997, 0.0001220703125000246]);
    const comment = powerSeries([5e307, 2.7e306, 1e308, 5e307], 1.0000000000287574e-5);
    assert.deepEqual(comment, [1.007110188824692, 5.43839501980973e-7, 2.0127520257356255e-5, 8.983962365431405e-6]);
  });

  // #173: the reciprocal root's x³ cancels; main answered 0 at x⁴ and x⁵ and twice the value at x³.
  it("answers ACOSH and ASINH of a large quadratic at every order", () => {
    const expected = [355.291251501643, 0.09999999999999999, 4.1865910519426956e-19, -0.0001666666666666667, 1.25e-5, -4.999999999999999e-7];
    ["ACOSH", "ASINH"].forEach((name) => {
      const spill = spilledColumnBeside(`=TAYLOR(LAMBDA(x,${name}(1E154+1E153*x+5E151*x^2)),0,5)`, [[0]]).map(Number);
      // x² is the remainder of terms near 1E-1 that cancel, so it is held to their size, not its own.
      assert.ok(Math.abs((spill[2] ?? NaN) - (expected[2] ?? 0)) <= RELATIVE_TOLERANCE, `${name}: ${JSON.stringify(spill)}`);
      [0, 1, 3, 4, 5].forEach((k) => {
        const value = expected[k] ?? 0;
        assert.ok(Math.abs((spill[k] ?? NaN) - value) <= RELATIVE_TOLERANCE * Math.abs(value), `${name} k = ${k}: ${JSON.stringify(spill)}`);
      });
    });
  });
});

describe("a power whose plain products underflow", () => {
  it("answers a coefficient whose plain products underflow to 0 (#167)", () => {
    // 0.5 · a_1 / √a_0 at 50 digits.
    assert.equal(powerSeries([2.839117556524439e-306, 1.2689682622849847e-305], 0.5)?.[1], 3.765555707582585e-153);
  });

  it("takes an underflowing step on the exact route before an overflowing one: the squares' coefficients, correctly rounded", () => {
    assert.deepEqual(
      spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E-150+1E-150*x+1E308*x^2+1E308*x^3)^2),0,3)", [[0]]),
      [1e-300, 2e-300, 2.0000000000000001e158, 4.0000000000000003e158],
    );
    assert.deepEqual(
      spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E-150+1.2345E-20*x^2+1E308*x^3)^2),0,3)", [[0]]),
      [1e-300, 0, 2.4689999999999998e-170, 2.0000000000000001e158],
    );
    // The recurrence at 60 digits: a first product rounded into the subnormal range.
    const spill = spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E200+5E-324*x+1E150*x^2)^1.5),0,2)", [[0]]);
    [9.999999999999999e299, 7.410984687618698e-224, 1.5e250].forEach((value, k) =>
      assert.ok(Math.abs(Number(spill[k]) - value) <= RELATIVE_TOLERANCE * value, JSON.stringify(spill)),
    );
  });

  it("keeps the plain recurrence's rounding where every product that underflows is exact", () => {
    assert.deepEqual(powerSeries([3 * 2 ** -540, 2 ** -530, 0.1], 1), [8.33534531056904e-163, 2.8451311993408992e-160, 0.10000000000000002]);
    // Exact first products (multiples of MIN_VALUE), then normal second ones whose rounding cancellation magnifies.
    const m = Number.MIN_VALUE;
    assert.equal(powerSeries([2 ** -1022, 450359962737050 * m, 34227357168016 * m], -0.5)?.[2], -3.3519519824869082e149);
  });

  it("takes any step that loses bits below the normal numbers on the exact route, however little", () => {
    // 0.5·MIN_VALUE rounds to 0; p_1 is 2^-564.
    assert.equal(powerSeries([2 ** -1022, Number.MIN_VALUE], 0.5)?.[1], 2 ** -564);
    // −0.5·3·MIN_VALUE rounds to −2·MIN_VALUE, then is multiplied by 2^511: p_1 is −3·2^458.
    assert.equal(powerSeries([2 ** -1022, 3 * Number.MIN_VALUE], -0.5)?.[1], -3 * 2 ** 458);
    // A loss of 2^-1076 against a sum of 2^-1024: p_2 is (1 + ε)·2^-425, which the plain step rounded to 2^-425.
    assert.equal(powerSeries([2 ** -600, 0, (1 + Number.EPSILON) * 2 ** -724], 0.5)?.[2], (1 + Number.EPSILON) * 2 ** -425);
    // The permit rejects some steps whose loss was harmless: at k = 5, (−2·1E-320)·p_3 is inexact. The series is then
    // the exact route's, correctly rounded.
    assert.deepEqual(powerSeries([1, 1, 1e-320, 0.3, 0.7, 0.2], 0.5), [1.0, 0.5, -0.125, 0.2125, 0.2359375, 0.008593750000000015]);
  });

  it("recovers a sum that cancels only after its products were rounded, and keeps one that cancels exactly", () => {
    assert.equal(powerSeries([2 ** -700, 2 ** -710, 1.0625 * 2 ** -722], 0.5)?.[2], 2 ** -377);
    assert.equal(powerSeries([2 ** -700, 2 ** -710, 2 ** -722], 0.5)?.[2], 0);
    // A later coefficient that cancels does not take the earlier ones back to the plain recurrence (main: 0).
    assert.deepEqual(
      powerSeries([2 ** -700, 2 ** -710, 1.0625 * 2 ** -722, 2 ** -737], 0.5),
      [4.3601508761683463e-106, 2.1289799200040754e-109, 3.248565551764031e-114, 0.0],
    );
  });
});

describe("a coefficient that is 0 or below the normal numbers beside others", () => {
  it("answers every order beside one at x that is 0 or subnormal", () => {
    // x's coefficient is 0 or subnormal; x² and x³ are mpmath's (4000 bits from the inputs as doubles), within an ulp.
    // Main answered #NUM!, the whole series falling back.
    const subnormalAtX: [string, number[]][] = [
      ["1E-249", [1e25, 0, 2.5e232, -1.875e-117]],
      ["1E-248", [1e25, 5e-324, 2.5e232, -1.8749999999999998e-116]],
    ];
    subnormalAtX.forEach(([b, expected]) => {
      const formula = `=TAYLOR(LAMBDA(x,(1E100+${b}*x+1E308*x^2)^0.25),0,3)`;
      const answers = spilledColumnBeside(formula, [[0]]).map(Number);
      assert.deepEqual(answers.slice(0, 2), expected.slice(0, 2), formula);
      expected
        .slice(2)
        .forEach((value, k) => assert.ok(Math.abs((answers[k + 2] ?? NaN) - value) <= RELATIVE_TOLERANCE * Math.abs(value), `${formula} k = ${k + 2}`));
    });
  });

  it("answers an order whose power coefficient rounds to 0 as main does without the overflowing order after it", () => {
    // x²'s coefficient of the square root, 5E-355, rounds to 0, which main answers for (1E308 + 1E-200·x²)^0.5 too; the
    // product with 1E150 after it cannot bring it back. Main answered #NUM! here only because x³ overflowed in the
    // plain route.
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,1E150*SQRT(1E308+1E-200*x^2+1E307*x^3)),0,3)", [[0]]), [1.0000000000000001e304, 0, 0, 5e302]);
    assert.deepEqual(powerSeries([1e308, 0, 1e-200], 0.5), [1e154, 0, 0]);
  });
});

describe("a start whose power is below the normal numbers (#503)", () => {
  // generate_taylor_power_reference.py; main answered 0 or #NUM! past the constant, as k·a_0 overflowed and the exact
  // route was left to a start whose power is normal.
  it("answers each coefficient correctly rounded where the plain recurrence overflows", () => {
    assert.deepEqual(powerSeries([1e308, 0, 5e307], -1), [1e-308, 0, -5e-309]);
    assert.deepEqual(powerSeries([1e308, 0, 5e307, 0, 1e308], -1), [1e-308, 0, -5e-309, 0, -7.5e-309]);
    assert.deepEqual(powerSeries([1e308, 5e307, 1e308, 1e307], -1), [1e-308, -5e-309, -7.5e-309, 7.75e-309]);
    assert.deepEqual(powerSeries([-1e308, 0, 5e307], -1), [-1e-308, 0, -5e-309]);
  });

  it("keeps the plain series where no step loses precision", () => {
    assert.deepEqual(powerSeries([1e300, 0, 1e300], -1.03), [9.9999999999998e-310, 0, -1.02999999999998e-309]);
    assert.deepEqual(powerSeries([1e308, 0, 1e-300], 0), [1, 0, 0]);
    // The plain recurrence's answer; worked exactly the linear coefficient would be -2.400000000000003e-309.
    assert.deepEqual(powerSeries([1e308, 2.4e307], -1), [1e-308, -2.4e-309]);
  });

  // A subnormal a_0^r carried as a pair could round a coefficient the plain series had right, near a tie, so a plain
  // coefficient before the first lost step stands where it is within the limit of the exact one.
  const PLAIN_LINEAR = 2.154199736365079e-46;
  const PLATFORM_ULPS = 4;
  it("keeps the plain series before its first lost step where the start's power is subnormal and not formed exactly", () => {
    // generate_taylor_power_underflow_reference.py; main answered -0 for x², as the step's quotient by 2·a_0 overflowed.
    assert.deepEqual(powerSeries([1e308, 0, 5e307], -1.0000001), [9.99929082893831e-309, 0, -4.9996459144337e-309]);
    // The plain route rests on Math.pow, whose last digit differs between platforms' math libraries.
    const start = 4.469444793151709e-247;
    const [power, linear] = powerSeries([start, 6665190414856574, 1e-300], 1.25) ?? [];
    // Its x² step loses bits. Before it, the plain start's power and x stand: the pair would round x the wrong way at a
    // near tie, though it rounds the start's power to mpmath's 1.155625114462735e-308, a grid step from Math.pow's.
    assert.equal(power, start ** 1.25);
    assert.equal(linear, (1.25 * 6665190414856574 * start ** 1.25) / start);
    assert.ok(linear !== undefined && Math.abs(linear - PLAIN_LINEAR) <= PLATFORM_ULPS * Number.EPSILON * PLAIN_LINEAR, String(linear));
  });

  // A weight that loses precision before a later product leaves the range is the first loss, so a longer truncation
  // answers the shorter one's coefficients.
  it("takes the first lost step whichever kind of loss comes later", () => {
    const shorter = powerSeries([1.04e-104, 1e5, 0, 0, 0], 3.0004000000000004);
    const longer = powerSeries([1.04e-104, 1e5, 0, 0, 0, 1e-200], 3.0004000000000004);
    // generate_taylor_power_underflow_reference.py: x⁴ of both.
    const fourth = 8.743632775917276e119;
    [shorter, longer].forEach((series) => assert.equal(series?.[4], fourth, JSON.stringify(series)));
    assert.deepEqual(longer?.slice(0, 5), shorter);
  });

  // Exact ties, worked by hand: a pair's approximation of a_0^r would round them away from even.
  it("rounds a tie to even where the start has an exact root", () => {
    // (2^820)^-1.25 = 2^-1025; the x coefficient is -1.25·2^-1025·2^-48 = -2.5 units of the least subnormal, and x²'s
    // -1.25·2^-822 (main answered -Infinity there, as the weight times a_2 overflowed).
    assert.deepEqual(powerSeries([2 ** 820, 2 ** 772, 2 ** 1023], -1.25), [2 ** -1025, -2 * Number.MIN_VALUE, -1.25 * 2 ** -822]);
    // ((5·2^-215)^4)^1.25 = 3125·2^-1075 = 1562.5 units; x's coefficient is 1.25·5·2^-215.
    assert.deepEqual(powerSeries([(5 * 2 ** -215) ** 4, 1], 1.25), [1562 * Number.MIN_VALUE, 6.25 * 2 ** -215]);
    // (2^640)^(-205/128) = 2^-1025 by a 128th root; x's coefficient is -205/128·2^-1025·2^-43 = -102.5 units.
    assert.deepEqual(powerSeries([2 ** 640, 2 ** 597, 2 ** 1023], -205 / 128), [2 ** -1025, -102 * Number.MIN_VALUE, (-205 / 128) * 2 ** -642]);
  });

  // generate_taylor_power_underflow_reference.py; main answered 0 past the start, as the first step's product underflowed.
  it("answers the coefficients past a subnormal fractional start power lost to underflow (#740)", () => {
    const formula = "=TAYLOR(LAMBDA(x,(4.13722994627155E-142-7.82733916584157E-109*x+4.78383472955613E-73*x^2)^2.25),0,2)";
    assert.deepEqual(spilledColumnBeside(formula, [[0]]), [7.71963e-319, -3.28612247078987e-285, 2.0122650991047196e-249]);
  });

  // generate_taylor_power_underflow_reference.py; p₀ keeps a few digits, so main's x² before the lost x³ was off.
  it("takes the exact coefficient before the first lost step where a subnormal start power scaled it past the limit", () => {
    const series = [1.2908905299846084e-142, 0, -1.017459482420236e100, -6.383859042543917e-51, 0];
    assert.deepEqual(powerSeries(series, 2.25), [5.617e-320, 0, -9.961194274071872e-78, -6.249964862463762e-228, 4.90703478285327e164]);
  });

  it("works a subnormal start power of a whole number of halves through its exact square", () => {
    // generate_taylor_power_reference.py; main answered -Infinity for x².
    assert.deepEqual(powerSeries([2 ** 685, 0, 2 ** 1023], -1.5), [4.916765043723e-310, 0, -4.129611995700825e-208]);
  });

  it("scales the subnormal coefficient back instead of a silent 0", () => {
    const spill = spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E308+5E307*x^2)^(-1)*1E308),0,2)", [[0]]);
    assert.deepEqual(spill, [1e-308 * 1e308, 0, -5e-309 * 1e308]);
    assert.ok(Math.abs(Number(spill[2]) + 0.5) < 1e-15, JSON.stringify(spill));
  });
});
