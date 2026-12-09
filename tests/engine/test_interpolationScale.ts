// The power-of-two shifts INTERP and SPLINE work on (interpolationScale.ts), both ways, the issue's formulas,
// and, over generated known points, that SPLINE(2^a·x, 2^b·y, 2^a·t) = 2^b·SPLINE(x, y, t) and the same for
// INTERP, bit for bit. Generated cases print their seed; rerun one with INTERPOLATION_SCALE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { shiftedBack, shiftedNearOne, shiftedUnit } from "../../src/engine/functions/interpolationScale.ts";
import { interpolatedAt, splineAt, type KnownPoints, type SplineBoundary } from "../../src/engine/functions/interpolation-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const LARGEST_EXPONENT = 1023;
const GENERATED_CASES = 400;
const MOST_POINTS = 10;
// Shifted inputs and answers stay within 2^±KEEP_WITHIN, so every one of them is a normal number.
const KEEP_WITHIN = 1000;
const BOUNDARIES: readonly SplineBoundary[] = ["not-a-knot", "natural"];
// scipy's three-point not-a-knot system compares a width with 1, which is not scale-free: the engine keeps
// the pivot the data as written picks, so a shift may pick the other, and the answers differ in rounding,
// within this much of the larger of the answer and the largest |y|.
const PARABOLA_TOLERANCE = 1e-12;

describe("shiftedNearOne", () => {
  it("brings the largest known |x| and |y| into [1, 2), and shifts the x asked with x", () => {
    const shifted = shiftedNearOne({ xs: [-12, 3, 5], ys: [0.001, -0.0035, 0] }, 7);
    assert.deepEqual([shifted.xExponent, shifted.yExponent], [3, -9]);
    assert.deepEqual(shifted.points, { xs: [-1.5, 0.375, 0.625], ys: [0.512, -1.792, 0] });
    assert.equal(shifted.x, 0.875);
  });

  it("leaves points already near 1 alone", () => {
    const points = { xs: [1, 1.5, 1.75], ys: [-1.25, 1, 0] };
    const shifted = shiftedNearOne(points, 1.2);
    assert.deepEqual(shifted, { points, x: 1.2, xExponent: 0, yExponent: 0 });
  });

  it("brings points near the largest number down and subnormal ones up, exactly", () => {
    const shifted = shiftedNearOne({ xs: [1e308, 1.5e308], ys: [5e-324, 1.5e-323] }, 1.2e308);
    assert.deepEqual([shifted.xExponent, shifted.yExponent], [LARGEST_EXPONENT, -1073]);
    assert.deepEqual(shifted.points.ys, [0.5, 1.5]);
    assert.deepEqual(
      shifted.points.xs.map((x) => timesPowerOfTwo(x, LARGEST_EXPONENT)),
      [1e308, 1.5e308],
    );
  });

  it("shifts all-zero known y, and no known points at all, by nothing", () => {
    assert.deepEqual(shiftedNearOne({ xs: [1, 2], ys: [0, 0] }, 3).yExponent, 0);
    assert.deepEqual(shiftedNearOne({ xs: [], ys: [] }, 3), { points: { xs: [], ys: [] }, x: 3, xExponent: 0, yExponent: 0 });
  });

  it("leaves the points as written when the x asked would pass the largest number", () => {
    const points = { xs: [1e-300, 2e-300, 3e-300], ys: [7, 7, 7] };
    assert.deepEqual(shiftedNearOne(points, 1e300), { points, x: 1e300, xExponent: 0, yExponent: 0 });
    assert.equal(splineAt(points, 1e300, "natural"), 7);
  });

  it("rounds an x asked far below the known x to 0, where it no longer moves the answer", () => {
    assert.equal(shiftedNearOne({ xs: [1e300, 2e300], ys: [1, 2] }, 1e-300).x, 0);
  });
});

describe("shiftedBack", () => {
  it("multiplies an answer back by y's power of two", () => {
    const shifted = shiftedNearOne({ xs: [1, 2], ys: [1e300, 3e300] }, 1.5);
    assert.equal(shiftedBack(shifted.points.ys[1] ?? 0, shifted), 3e300);
  });

  it("answers Infinity past the largest number, and rounds below the smallest once", () => {
    const up = shiftedNearOne({ xs: [1, 2], ys: [1e308, 1.5e308] }, 1.5);
    assert.equal(shiftedBack(4, up), Number.POSITIVE_INFINITY);
    const down = shiftedNearOne({ xs: [1, 2], ys: [5e-324, 1e-323] }, 1.5);
    assert.equal(shiftedBack(1.25, down), 1e-323);
    assert.ok(Object.is(shiftedBack(-0.25, down), -0));
  });
});

const unitFor = (xExponent: number): number => shiftedUnit({ points: { xs: [], ys: [] }, x: 0, xExponent, yExponent: 0 });

describe("shiftedUnit", () => {
  it("is what 1 is on the shifted x", () => {
    assert.equal(unitFor(0), 1);
    assert.equal(unitFor(5), 2 ** -5);
    assert.equal(unitFor(-3), 8);
    assert.equal(unitFor(LARGEST_EXPONENT), 2 ** -LARGEST_EXPONENT);
  });

  it("is capped at 8, past every width pivoting compares it with, so it stays finite for subnormal x", () => {
    assert.equal(unitFor(-4), 8);
    assert.equal(unitFor(-1074), 8);
  });
});

describe("the issue's formulas", () => {
  it("answer the spline of the points shifted near 1, shifted back", () => {
    assert.equal(formulaValue("=SPLINE(2.5E300,{1E300,2E300,3E300,4E300,5E300},{1,4,9,16,25})"), 6.25);
    assert.equal(formulaValue("=SPLINE(2.5,{1,2,3,4,5},{1E307,4E307,9E307,16E307,2.5E307})"), 5.8984375e307);
    assert.equal(formulaValue("=SPLINE(2.5E-300,{1E-300,2E-300,3E-300,4E-300,5E-300},{1,4,9,16,25})"), 6.249999999999999);
    assert.equal(formulaValue("=SPLINE(2.5,{1,2,3,4,5},{1,4,9,16,25})"), 6.25);
  });

  it("keep the cubic term a width near the largest number underflowed (natural ends)", () => {
    assert.equal(
      formulaValue('=SPLINE(2.5E300,{1E300,2E300,3E300,4E300,5E300},{1,4,9,16,25},"natural")'),
      formulaValue('=SPLINE(2.5,{1,2,3,4,5},{1,4,9,16,25},"natural")'),
    );
  });

  it("answer INTERP's end y as written at and outside the known points, though a shift would round it away", () => {
    assert.equal(formulaValue("=INTERP(1,{1,2},{5E-324,1E308})"), 5e-324);
    assert.equal(formulaValue("=INTERP(0,{1,2},{5E-324,1E308})"), 5e-324);
  });

  it("answer the known y as written at a knot a piece starts at, though a shift would round it away", () => {
    assert.equal(formulaValue('=SPLINE(1,{1,2},{5E-324,1E308},"natural")'), 5e-324);
    assert.equal(formulaValue("=SPLINE(2,{1,2,3},{1E308,5E-324,1E308})"), 5e-324);
    assert.equal(formulaValue("=INTERP(2,{1,2,3},{1E308,5E-324,1E308})"), 5e-324);
  });

  it("answer INTERP where a slope or a difference of y passes the largest number", () => {
    assert.equal(formulaValue("=INTERP(1.5,{1,2},{-1E308,1E308})"), 0);
    assert.equal(formulaValue("=INTERP(1.5E-300,{1E-300,2E-300},{1E10,4E10})"), 25000000000);
  });

  it("answer #NUM! where the value itself is past the largest number", () => {
    assert.equal(formulaValue("=SPLINE(10,{1,2,3},{1E308,1.5E308,1.7E308})"), "#NUM!");
    assert.equal(formulaValue("=INTERP(1.5,{1,2},{1E308,1.7E308})"), 1.35e308);
  });
});

describe("scipy's three-point not-a-knot system on shifted points", () => {
  // What the engine answered before it shifted points (main at a234b3b8): its partial pivoting compares a
  // width with 1 there, so these pin that shifting keeps that choice. scipy's dense solve rounds differently.
  it("answers as the points as written did, bit for bit", () => {
    assert.equal(splineAt({ xs: [9, 11, 17], ys: [-8.2, -1, -33.07] }, 13, "not-a-knot"), -2.7450000000000014);
    const small = { xs: [-0.0032032332522794606, -0.00032863065522164116, 0.0023369656732631847], ys: [-2, -3, -7] };
    assert.equal(splineAt(small, 0.006686554035617347, "not-a-knot"), -19.87576074808578);
    const tiny = {
      xs: [-18.02102285437286, -17.633191154401285, -11.383081475637853],
      ys: [-6.744612290067026e-10, -0.000005838750537944204, -1.903051471982938e-8],
    };
    assert.equal(splineAt(tiny, -14.892244574163573, "not-a-knot"), -0.00002644785995245125);
  });
});

const between = (random: Random, low: number, high: number): number => low + (high - low) * random();

/** Rising x at some decade from 1E-20 to 1E20, spaced unevenly. */
function risingXs(random: Random, count: number): number[] {
  const scale = 10 ** Math.round(between(random, -20, 20));
  const start = between(random, -10, 10) * scale;
  return Array.from({ length: count })
    .reduce<number[]>((xs) => [...xs, (xs.at(-1) ?? start) + between(random, 0.01, 5) * scale], [start])
    .slice(1);
}

/** y at some decade from 1E-20 to 1E20, a few of them 0. */
function someYs(random: Random, count: number): number[] {
  const scale = 10 ** Math.round(between(random, -20, 20));
  return Array.from({ length: count }, () => (random() < 0.2 ? 0 : between(random, -10, 10) * scale));
}

const binaryExponent = (value: number): number => Math.floor(Math.log2(Math.abs(value)));
const exponentsOf = (values: readonly number[]): number[] => values.filter((value) => value !== 0).map(binaryExponent);

/** A shift keeping every nonzero value within 2^±KEEP_WITHIN. */
function shiftFor(random: Random, values: readonly number[]): number {
  const exponents = exponentsOf(values);
  const [low, high] = [-KEEP_WITHIN - Math.min(0, ...exponents), KEEP_WITHIN - Math.max(0, ...exponents)];
  return Math.round(between(random, low, high));
}

const shiftedBy = (values: readonly number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, exponent));

const isNormalOrZero = (value: number | SpreadsheetError): boolean => typeof value !== "number" || value === 0 || Math.abs(value) >= SMALLEST_NORMAL;

interface Shifted {
  points: KnownPoints;
  scaled: KnownPoints;
  t: number;
  a: number;
  b: number;
}

function generated(random: Random): Shifted {
  const count = 1 + Math.floor(random() * MOST_POINTS);
  const points = { xs: risingXs(random, count), ys: someYs(random, count) };
  const [first, last] = [points.xs[0] ?? 0, points.xs.at(-1) ?? 0];
  const t = pick(random, [between(random, first, last), first - between(random, 0, last - first), last + random() * (last - first), ...points.xs]);
  const [a, b] = [shiftFor(random, [...points.xs, t]), shiftFor(random, points.ys)];
  return { points, scaled: { xs: shiftedBy(points.xs, a), ys: shiftedBy(points.ys, b) }, t, a, b };
}

const shownOf = (value: number | SpreadsheetError): number | string => (isSpreadsheetErrorValue(value) ? value.code : value);

const largestOf = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

/** The answer on the shifted points against the answer on the points shifted by 2^b: the same bit for bit,
 *  or, for `nearBy` (the largest shifted |y|), within PARABOLA_TOLERANCE of it. */
function assertShifts(name: string, base: number | SpreadsheetError, scaled: number | SpreadsheetError, b: number, nearBy: number | null): void {
  const expected = typeof base === "number" ? timesPowerOfTwo(base, b) : base;
  if (!isNormalOrZero(expected)) return;
  if (nearBy === null || typeof expected !== "number" || typeof scaled !== "number")
    return assert.ok(Object.is(shownOf(scaled), shownOf(expected)), `${name}: ${String(shownOf(scaled))} vs ${String(shownOf(expected))}`);
  assert.ok(Math.abs(scaled - expected) <= PARABOLA_TOLERANCE * Math.max(Math.abs(expected), nearBy), `${name}: ${scaled} vs ${expected}`);
}

const baseSeed = Number(process.env["INTERPOLATION_SCALE_SEED"] ?? Date.now() % 1_000_000);

describe(`answers shift with the points, bit for bit (seed ${baseSeed})`, () => {
  it("SPLINE(2^a·x, 2^b·y, 2^a·t) = 2^b·SPLINE(x, y, t), and INTERP the same", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { points, scaled, t, a, b } = generated(random);
      const label = `seed ${baseSeed}: ${JSON.stringify({ points, t, a, b })}`;
      assertShifts(`INTERP ${label}`, interpolatedAt(points, t), interpolatedAt(scaled, timesPowerOfTwo(t, a)), b, null);
      BOUNDARIES.forEach((boundary) => {
        const nearBy = boundary === "not-a-knot" && points.xs.length === 3 ? largestOf(scaled.ys) : null;
        assertShifts(`SPLINE ${boundary} ${label}`, splineAt(points, t, boundary), splineAt(scaled, timesPowerOfTwo(t, a), boundary), b, nearBy);
      });
    });
  });
});
