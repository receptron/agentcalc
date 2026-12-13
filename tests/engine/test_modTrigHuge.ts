// MOD is the exact remainder of its two numbers, signed like the divisor, and #NUM! once the quotient
// reaches Excel's cap; SIN, COS, TAN and their reciprocals refuse 2^27 and past, the hyperbolic
// reciprocals do not; ACOSH is #NUM! where x squared overflows. Generated inputs span every exponent and
// both signs, near the limits and near multiples of the divisor; rerun one seed with MOD_TRIG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MOD_QUOTIENT_LIMIT, modulo } from "../../src/engine/excelModulo.ts";
import {
  CIRCULAR_ARGUMENT_LIMIT,
  cosecant,
  cosine,
  cotangent,
  hyperbolicCosecant,
  hyperbolicCotangent,
  hyperbolicSecant,
  inverseHyperbolicCosine,
  secant,
  sine,
  tangent,
} from "../../src/engine/functions/trigonometry-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const baseSeed = Number(process.env["MOD_TRIG_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 20000;
const SMALLEST_EXPONENT = -290;
const LARGEST_EXPONENT = 300;
const MANTISSA_BITS = 52n;
const EXPONENT_MASK = 0x7ffn;
const EXPONENT_BIAS = 1075;
const SIGN_SHIFT = 63n;
const ULP_STEPS = [-2, -1, 0, 1, 2];

/** A double as `units` × 2^`exponent`, both exact. */
function scaledInteger(x: number): { units: bigint; exponent: number } {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> MANTISSA_BITS) & EXPONENT_MASK);
  const fraction = bits & ((1n << MANTISSA_BITS) - 1n);
  const units = biased === 0 ? fraction : fraction | (1n << MANTISSA_BITS);
  return { units: bits >> SIGN_SHIFT ? -units : units, exponent: Math.max(biased, 1) - EXPONENT_BIAS };
}

/** value − divisor × FLOOR(value / divisor) in exact arithmetic, rounded once. */
function exactRemainder(value: number, divisor: number): number {
  const [v, d] = [scaledInteger(value), scaledInteger(divisor)];
  const exponent = Math.min(v.exponent, d.exponent);
  const [vi, di] = [v.units << BigInt(v.exponent - exponent), d.units << BigInt(d.exponent - exponent)];
  const remainder = vi % di;
  const signed = remainder !== 0n && remainder < 0n !== di < 0n ? remainder + di : remainder;
  return Number(signed) * 2 ** exponent;
}

const anyMagnitude = (random: Random): number => (1 + random()) * 10 ** Math.floor(SMALLEST_EXPONENT + random() * (LARGEST_EXPONENT - SMALLEST_EXPONENT));
const signed = (random: Random, x: number): number => (random() < 0.5 ? -x : x);
const ulpsAway = (x: number, steps: number): number => x + steps * Math.abs(x) * Number.EPSILON;
const QUOTIENTS = [0, 1, 2, 7, 1e3, 2 ** 27 - 1, 2 ** 40, MOD_QUOTIENT_LIMIT - 1, MOD_QUOTIENT_LIMIT, 2 ** 52];

/** A dividend and divisor: a quotient from the list or random, nudged by a few units in the last place. */
function generatedDivision(random: Random): { value: number; divisor: number } {
  const divisor = signed(random, anyMagnitude(random));
  const quotient = random() < 0.5 ? pick(random, QUOTIENTS) : random() * 10 ** Math.floor(random() * 16);
  const value = signed(random, ulpsAway(quotient * Math.abs(divisor), pick(random, ULP_STEPS)));
  return Number.isFinite(value) && Math.abs(value) > 10 ** SMALLEST_EXPONENT ? { value, divisor } : { value: divisor * 3.5, divisor };
}

const NEAR_LIMITS = [CIRCULAR_ARGUMENT_LIMIT, Math.sqrt(Number.MAX_VALUE), 1];
const generatedArgument = (random: Random): number =>
  signed(random, random() < 0.5 ? ulpsAway(pick(random, NEAR_LIMITS), pick(random, ULP_STEPS)) : anyMagnitude(random));

describe("recorded Excel answers", () => {
  recordedCases("mod-trig-huge-excel.json").forEach((recorded) => {
    it(`${recorded.id} ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("MOD", () => {
  it("at the recorded boundaries", () => {
    assert.equal(modulo(1125899999999.5, 1), 0.5);
    assert.equal(modulo(MOD_QUOTIENT_LIMIT, 1), NUM_ERROR);
    assert.equal(modulo(-MOD_QUOTIENT_LIMIT, 1), NUM_ERROR);
    assert.equal(modulo(MOD_QUOTIENT_LIMIT, -1), NUM_ERROR);
    assert.equal(modulo(0.7 * 134217727, 0.7), 0.6999999970197677);
    assert.equal(modulo(1e15, 7.45058059692383e6), 7450580.34692383);
    assert.equal(modulo(5, 0), DIV_ZERO_ERROR);
    assert.ok(Object.is(modulo(-4, 2), 0));
  });

  it(`is the exact remainder below the cap and #NUM! from it (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { value, divisor } = generatedDivision(random);
      const label = `seed ${baseSeed}: MOD(${value}, ${divisor})`;
      const expected = Math.abs(value / divisor) >= MOD_QUOTIENT_LIMIT ? NUM_ERROR : exactRemainder(value, divisor);
      assert.ok(Object.is(modulo(value, divisor), expected), label);
    });
  });
});

describe("trigonometric functions of huge x", () => {
  it("SIN, COS and TAN refuse 2^27 and past; COTH, CSCH and SECH tend to 1, 0 and 0", () => {
    assert.equal(sine(134217727.5), Math.sin(134217727.5));
    [sine, cosine, tangent].forEach((rule) => assert.equal(rule(-CIRCULAR_ARGUMENT_LIMIT), NUM_ERROR));
    assert.deepEqual([hyperbolicCotangent(9999999999999), hyperbolicCosecant(9999999999999), hyperbolicSecant(9999999999999)], [1, 0, 0]);
    assert.ok(Object.is(hyperbolicCosecant(-9999999999999), 0));
    assert.equal(inverseHyperbolicCosine(1e200), NUM_ERROR);
    assert.equal(inverseHyperbolicCosine(1e100), Math.acosh(1e100));
  });

  it(`each limit is a boundary (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const x = generatedArgument(random);
      const label = `seed ${baseSeed}: ${x}`;
      const circular = Math.abs(x) < CIRCULAR_ARGUMENT_LIMIT;
      assert.equal(sine(x), circular ? Math.sin(x) : NUM_ERROR, label);
      [cosine, tangent, cotangent, cosecant, secant].forEach((rule) => assert.equal(rule(x) === NUM_ERROR, !circular, label));
      [hyperbolicCotangent, hyperbolicCosecant, hyperbolicSecant].forEach((rule) => assert.equal(typeof rule(x), "number", label));
      assert.equal(inverseHyperbolicCosine(x) === NUM_ERROR, x < 1 || !Number.isFinite(x * x), label);
    });
  });
});
