// Where Excel's IM* functions refuse a complex number for its size (#863): IMLN, IMSQRT and IMPOWER
// form |z|² as x·x + y·y with each square flushed to 0 when subnormal, and the trigonometric ones
// take no circular part from 2^27 on. Generated: parts at every binary exponent, both signs, beside
// the thresholds, pure real and pure imaginary; each answer is checked against the rule stated here
// apart from the code.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cos, cosh, cot, csc, csch, exp, log, power, sec, sech, sin, sinh, squareRoot, tan } from "../../src/engine/functions/complex-math.ts";
import type { Complex } from "../../src/engine/functions/complexNumber.ts";
import { isCircularPart, shortcutSquaredModulusOf, squaredModulusOf } from "../../src/engine/functions/complexModulus.ts";
import { expectAll } from "./formulaAnswers.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const CIRCULAR_LIMIT = 2 ** 27;
const SMALLEST_EXPONENT = -1074;
const LARGEST_EXPONENT = 1023;
// The imaginary parts beside every real one: one exponent in this many, so the run stays short.
const SPARSE_STRIDE = 16;

const bits = new DataView(new ArrayBuffer(8));
/** The double `units` steps from `x` (x > 0). */
const stepped = (x: number, units: number): number => {
  bits.setFloat64(0, x);
  bits.setBigInt64(0, bits.getBigInt64(0) + BigInt(units));
  return bits.getFloat64(0);
};
const around = (x: number): number[] => [stepped(x, -1), x, stepped(x, 1)];
const THRESHOLDS = [2 ** -511, 2 ** 511, 2 ** 512, Math.sqrt(Number.MAX_VALUE), Math.sqrt(Number.MAX_VALUE / 2), CIRCULAR_LIMIT].flatMap(around);
const exponents = (stride: number): number[] =>
  Array.from({ length: Math.floor((LARGEST_EXPONENT - SMALLEST_EXPONENT) / stride) + 1 }, (_, k) => SMALLEST_EXPONENT + k * stride);
const signed = (parts: number[]): number[] => [0, ...parts.flatMap((part) => [part, -part])];
const EVERY_PART = signed([...exponents(1).map((e) => 2 ** e), ...THRESHOLDS]);
const SOME_PARTS = signed([...exponents(SPARSE_STRIDE).map((e) => 1.37 * 2 ** e), ...THRESHOLDS]);
const GENERATED: Complex[] = EVERY_PART.flatMap((x) =>
  SOME_PARTS.flatMap((y) => [
    { re: x, im: y },
    { re: y, im: x },
  ]),
);

/** The rule apart from the code: x·x + y·y with subnormal squares as 0. */
const squareSum = (z: Complex): number => [z.re * z.re, z.im * z.im].filter((square) => square >= SMALLEST_NORMAL).reduce((sum, square) => sum + square, 0);
const isPure = (z: Complex): boolean => z.re === 0 || z.im === 0;
const overflows = (z: Complex): boolean => squareSum(z) === Number.POSITIVE_INFINITY;
const vanishes = (z: Complex): boolean => squareSum(z) === 0;
const finiteAnswer = (z: Complex | null): boolean => z !== null && Number.isFinite(z.re) && Number.isFinite(z.im);
const isSubnormal = (x: number): boolean => x !== 0 && Math.abs(x) < SMALLEST_NORMAL;

describe("complex modulus limits, on generated parts", () => {
  it("the squared modulus is past the largest number, 0 or positive exactly as x·x + y·y with subnormal squares as 0", () => {
    GENERATED.forEach((z) => {
      const expected = overflows(z) ? "overflow" : vanishes(z) ? "vanished" : "finite";
      assert.equal(squaredModulusOf(z), expected, JSON.stringify(z));
      assert.equal(shortcutSquaredModulusOf(z), isPure(z) && !(z.re === 0 && z.im === 0) ? "finite" : expected, JSON.stringify(z));
    });
  });

  it("IMLN refuses where the sum overflows or vanishes, a pure part aside, and answers elsewhere", () => {
    GENERATED.forEach((z) => {
      const refused = z.re === 0 && z.im === 0 ? true : !isPure(z) && (overflows(z) || vanishes(z));
      assert.equal(log(z) === null, refused, JSON.stringify(z));
    });
  });

  it("IMSQRT refuses where the sum overflows even for a pure part, is 0 where it vanishes, and is a number elsewhere", () => {
    GENERATED.forEach((z) => {
      const root = squareRoot(z);
      if (overflows(z)) assert.equal(root, null, JSON.stringify(z));
      else if (vanishes(z)) assert.deepEqual(root, { re: 0, im: 0 }, JSON.stringify(z));
      else assert.ok(finiteAnswer(root) && (root?.re !== 0 || root.im !== 0), JSON.stringify(z));
    });
  });

  it("IMPOWER refuses where the sum overflows, a pure part aside; a zero modulus to a positive power is 0; no part is subnormal", () => {
    [-2.5, -1, 0.5, 2, 3.7].forEach((n) =>
      GENERATED.forEach((z) => {
        const answer = power(z, n);
        const zeroModulus = (z.re === 0 && z.im === 0) || (!isPure(z) && vanishes(z));
        if (!isPure(z) && overflows(z)) assert.equal(answer, null, `${JSON.stringify(z)}^${n}`);
        else if (zeroModulus) assert.deepEqual(answer, n > 0 ? { re: 0, im: 0 } : null, `${JSON.stringify(z)}^${n}`);
        if (answer !== null) assert.ok(!isSubnormal(answer.re) && !isSubnormal(answer.im), `${JSON.stringify(z)}^${n}`);
      }),
    );
  });

  it("the trigonometric functions refuse a circular part from 2^27 on, the settled far answers aside", () => {
    const beyond = (part: number): boolean => Math.abs(part) >= CIRCULAR_LIMIT;
    GENERATED.forEach((z) => {
      assert.equal(isCircularPart(z.re), !beyond(z.re));
      [sin, cos].forEach((rule) => beyond(z.re) && assert.equal(rule(z), null, JSON.stringify(z)));
      [sinh, cosh, exp].forEach((rule) => beyond(z.im) && assert.equal(rule(z), null, JSON.stringify(z)));
      const saturated = !Number.isFinite(Math.cosh(2 * z.im));
      [tan, cot].forEach((rule) => beyond(z.re) && assert.equal(rule(z) === null, !saturated, JSON.stringify(z)));
      // Past these sizes the reciprocal's denominator is past the largest number, and the answer 0.
      [sec, csc].forEach((rule) => beyond(z.re) && Math.abs(z.im) < 1 && assert.equal(rule(z), null, JSON.stringify(z)));
      [sech, csch].forEach((rule) => beyond(z.im) && Math.abs(z.re) < 1 && assert.equal(rule(z), null, JSON.stringify(z)));
    });
  });
});

describe("complex modulus limits, at the thresholds", () => {
  it("a square at the smallest normal number is kept, one below it is 0", () => {
    const [below, at] = around(2 ** -511);
    assert.equal(squaredModulusOf({ re: at ?? 0, im: at ?? 0 }), "finite");
    assert.equal(squaredModulusOf({ re: below ?? 0, im: below ?? 0 }), "vanished");
  });

  it("the sum overflows past the largest number, though |z| itself would not", () => {
    const half = Math.sqrt(Number.MAX_VALUE / 2);
    assert.equal(squaredModulusOf({ re: half, im: half }), "finite");
    assert.equal(squaredModulusOf({ re: stepped(half, 2), im: stepped(half, 2) }), "overflow");
    assert.equal(shortcutSquaredModulusOf({ re: 0, im: Number.MAX_VALUE }), "finite");
  });

  it("2^27 is the first circular part refused", () => {
    assert.equal(isCircularPart(stepped(CIRCULAR_LIMIT, -1)), true);
    assert.equal(isCircularPart(CIRCULAR_LIMIT), false);
    assert.equal(isCircularPart(-CIRCULAR_LIMIT), false);
  });

  // The recorded Mac 365 answers, and both sides of the limits (below 2^27, sin x·cosh 1 + i cos x·sinh 1 by Python's libm).
  it("answer the recorded formulas and both sides of each limit", () => {
    expectAll([
      ['=IMLN("1E+300i")', "690.775527898214+1.5707963267949i"],
      ['=IMLOG10("1E+200+1E+200i")', "#NUM!"],
      ['=IMLOG2("1e-160+1e-160i")', "#NUM!"],
      ['=IMSQRT("1E+300i")', "#NUM!"],
      ['=IMSQRT("1e-160+1e-160i")', "0"],
      ['=IMPOWER("1E+300i",-1)', "-1E-300i"],
      ['=IMPOWER("1e-160+1e-160i",2)', "0"],
      ['=IMPOWER("1e-160+1e-160i",-1)', "#NUM!"],
      ['=IMSIN("134217727+i")', "-1.47517479264264-0.344790402059876i"],
      ['=IMSIN("134217728+i")', "#NUM!"],
      ['=IMSINH("1+134217728i")', "#NUM!"],
      ['=IMSEC("1e10+1e10i")', "0"],
      ['=IMTAN("1E+300+1E+300i")', "i"],
    ]);
  });
});
