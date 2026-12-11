// The power-of-two shifts INTERP and SPLINE work on (interpolationScale.ts), both ways, the issue's formulas,
// and, over generated known points, that SPLINE(2^a·x, 2^b·y, 2^a·t) = 2^b·SPLINE(x, y, t) and the same for
// INTERP, bit for bit, and SPLINE(2^a·x, y, 2^a·t) = SPLINE(x, y, t) for known y spanning past the range.
// Generated cases print their seed; rerun one with INTERPOLATION_SCALE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answeredShifted, lossyShiftExponent, shiftedBack, shiftedNearOne, type ShiftedPoints } from "../../src/engine/functions/interpolationScale.ts";
import { interpolatedAt, splineAt, type SplineBoundary } from "../../src/engine/functions/interpolation-math.ts";
import type { KnownPoints } from "../../src/engine/functions/knownPoints.ts";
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
// Spanning y reach up to 2^SPANNING_TOP.
const SPANNING_TOP = 900;
// The natural-ends system rounds a few units in the last place here.
const NATURAL_ROUNDING = 1e-14;
// 1E308 is 2^1023 and some; over widths of 0.5 the headroom asks it down by 3 + 16 bits.
const SPANNING_SHIFT = 19;
// 1E10 is 2^33 and some; a width of 2^-333 asks 33 + 3·333 + 16 − 1023 bits.
const NARROW_SHIFT = 25;

const asWritten = (points: KnownPoints, x: number): void => assert.deepEqual(shiftedNearOne(points, x), { points, x, xExponent: 0, yExponent: 0 });

describe("shiftedNearOne", () => {
  it("brings the largest known |x| and |y| near 1, and shifts the x asked with x", () => {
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

  it("leaves the points as written when x's shift would lose a value: an x asked past the range, or an x far below the largest", () => {
    asWritten({ xs: [1e-300, 2e-300, 3e-300], ys: [7, 7, 7] }, 1e300);
    asWritten({ xs: [1e300, 2e300], ys: [1, 2] }, 1e-300);
    asWritten({ xs: [5e-324, 1e308], ys: [0, 1e308] }, 1);
    assert.equal(splineAt({ xs: [1e-300, 2e-300, 3e-300], ys: [7, 7, 7] }, 1e300, "natural"), 7);
  });

  it("shifts x where known y span past the range of a number, and y only as far as the cubic terms need", () => {
    assert.deepEqual(shiftedNearOne({ xs: [1, 2], ys: [5e-324, 1e300] }, 1.5), {
      points: { xs: [0.5, 1], ys: [5e-324, 1e300] },
      x: 0.75,
      xExponent: 1,
      yExponent: 0,
    });
    const nearLargest = shiftedNearOne({ xs: [1, 2], ys: [5e-324, 1e308] }, 1.5);
    assert.deepEqual([nearLargest.points.ys, nearLargest.yExponent], [[0, timesPowerOfTwo(1e308, -SPANNING_SHIFT)], SPANNING_SHIFT]);
  });
});

describe("lossyShiftExponent", () => {
  it("is 0 while y over the cube of the narrowest width keeps the headroom below the largest number", () => {
    assert.equal(lossyShiftExponent([5e-324, 1e300], [0.5, 1]), 0);
  });

  it("shifts down by what passes it, never more than the full shift", () => {
    assert.equal(lossyShiftExponent([5e-324, 1e308], [0.5, 1]), SPANNING_SHIFT);
    assert.equal(lossyShiftExponent([5e-324, 1e10], [0, 2 ** -333]), NARROW_SHIFT);
    assert.equal(lossyShiftExponent([5e-324, 1e300], [0, 2 ** -400, 1]), 996);
  });

  it("does not shift y with no width (one known point) or no nonzero y", () => {
    assert.equal(lossyShiftExponent([1e300], [1]), 0);
    assert.equal(lossyShiftExponent([0, 0], [0, 1]), 0);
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

/** An answerOn that records the points it was given and answers `answer`. */
function recording(answer: number): { calls: ShiftedPoints[]; answerOn: (shifted: ShiftedPoints) => number } {
  const calls: ShiftedPoints[] = [];
  return { calls, answerOn: (shifted) => (calls.push(shifted), answer) };
}

describe("answeredShifted", () => {
  const spanning = { xs: [1, 2, 4], ys: [5e-324, 1.7e308, 7] };

  it("answers on the points shifted near 1, shifted back by y's power of two", () => {
    const { calls, answerOn } = recording(0.75);
    assert.equal(answeredShifted({ xs: [1, 2], ys: [3, 6] }, 1.5, answerOn), 3);
    assert.deepEqual(calls, [{ points: { xs: [0.5, 1], ys: [0.75, 1.5] }, x: 0.75, xExponent: 1, yExponent: 2 }]);
  });

  it("answers a known x's y as written where the shift lost digits of a known y", () => {
    const { calls, answerOn } = recording(Number.NaN);
    assert.equal(answeredShifted(spanning, 1, answerOn), 5e-324);
    assert.equal(answeredShifted(spanning, 4, answerOn), 7);
    assert.equal(calls.length, 0);
  });

  it("works a known x out as any other where the shift kept every y, or where nothing was shifted", () => {
    const kept = recording(2);
    assert.equal(answeredShifted({ xs: [1, 2], ys: [3, 6] }, 2, kept.answerOn), 8);
    const unshifted = recording(1);
    assert.equal(answeredShifted({ xs: [5e-324, 1e308], ys: [0, 1] }, 5e-324, unshifted.answerOn), 1);
    assert.deepEqual([kept.calls.length, unshifted.calls.length], [1, 1]);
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

  it("answer as the points as written do where they span more than the range of a number", () => {
    assert.equal(formulaValue("=INTERP(1E-300,{5E-324,1E308},{0,1E308})"), 1e-300);
    assert.equal(formulaValue("=INTERP(1,{1,2},{5E-324,1E308})"), 5e-324);
    assert.equal(formulaValue("=INTERP(2,{1,2,3},{1E308,5E-324,1E308})"), 5e-324);
    assert.equal(formulaValue("=SPLINE(1E-300,{5E-324,1E308},{0,1E308})"), 1e-300);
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

/** The answer on the shifted points against the answer on the points shifted by 2^b: the same bit for bit. */
function assertShifts(name: string, base: number | SpreadsheetError, scaled: number | SpreadsheetError, b: number): void {
  const expected = typeof base === "number" ? timesPowerOfTwo(base, b) : base;
  if (!isNormalOrZero(expected)) return;
  assert.ok(Object.is(shownOf(scaled), shownOf(expected)), `${name}: ${String(shownOf(scaled))} vs ${String(shownOf(expected))}`);
}

describe("three points under not-a-knot, two close together, asked far past them", () => {
  it("answer the same shifted, bit for bit (seeds 851115 and 481333 drew these)", () => {
    const first = { xs: [-2355365098153707, 1436131285468581.5, 1455064803522545.25], ys: [143500685.2261722, 539743156.1723351, 546396544.2031622] };
    const second = { xs: [-683240872696507776, -292235674577299584, -290885127022164032], ys: [-61238.53614553809, -18393.12710799277, 86019.76232603192] };
    [
      { points: first, t: 3777864950073272, a: -582, b: -830 },
      { points: second, t: 4301879572051456, a: -587, b: -276 },
    ].forEach(({ points, t, a, b }) => {
      const scaled = { xs: shiftedBy(points.xs, a), ys: shiftedBy(points.ys, b) };
      assertShifts("SPLINE not-a-knot", splineAt(points, t, "not-a-knot"), splineAt(scaled, timesPowerOfTwo(t, a), "not-a-knot"), b);
    });
  });
});

describe("known y spanning past the range of a number, x far from 1", () => {
  it("keep a tiny answer near the tiny known y where no step needs y shifted", () => {
    const points = { xs: [0, 1], ys: [5e-324, 1e300] };
    assert.equal(interpolatedAt(points, 5e-324), 4.940656458412466e-24);
    assert.equal(splineAt(points, 5e-324, "natural"), 4.940656458412466e-24);
  });

  it("answer a line in a segment of tiny x beside a huge x elsewhere", () => {
    assert.equal(interpolatedAt({ xs: [1e-300, 2e-300, 1e300], ys: [0, 1e300, 2] }, 1.5e-300), 5.000000000000002e299);
  });

  it("answer as the same points near 1 do, near the exact spline (-2E301 and 2.5E301, worked in rationals)", () => {
    const nearOne = { xs: [-1, -0.5, -0.25], ys: [0, 1e300, 5e-324] };
    const points = { xs: nearOne.xs.map((x) => x * 2 ** LARGEST_EXPONENT), ys: nearOne.ys };
    assert.equal(splineAt(points, 2 ** LARGEST_EXPONENT, "not-a-knot"), -2e301);
    const natural = splineAt(points, 2 ** LARGEST_EXPONENT, "natural");
    assert.equal(natural, splineAt(nearOne, 1, "natural"));
    assert.ok(typeof natural === "number" && Math.abs(natural - 2.5e301) <= NATURAL_ROUNDING * 2.5e301);
  });
});

/** Known y with a subnormal beside values up to 2^SPANNING_TOP, so y cannot be shifted exactly. */
function spanningYs(random: Random, count: number): number[] {
  const ys = Array.from({ length: count }, () => between(random, -10, 10) * 2 ** Math.round(between(random, 1, SPANNING_TOP)));
  ys[Math.floor(random() * count)] = between(random, 1, 2) * 2 ** Math.round(between(random, -1074, -1023));
  return ys;
}

const baseSeed = Number(process.env["INTERPOLATION_SCALE_SEED"] ?? Date.now() % 1_000_000);

describe(`answers shift with the points, bit for bit (seed ${baseSeed})`, () => {
  it("SPLINE(2^a·x, 2^b·y, 2^a·t) = 2^b·SPLINE(x, y, t), and INTERP the same", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { points, scaled, t, a, b } = generated(random);
      const label = `seed ${baseSeed}: ${JSON.stringify({ points, t, a, b })}`;
      assertShifts(`INTERP ${label}`, interpolatedAt(points, t), interpolatedAt(scaled, timesPowerOfTwo(t, a)), b);
      BOUNDARIES.forEach((boundary) =>
        assertShifts(`SPLINE ${boundary} ${label}`, splineAt(points, t, boundary), splineAt(scaled, timesPowerOfTwo(t, a), boundary), b),
      );
    });
  });
});

describe(`answers shift with x where y spans past the range, bit for bit (seed ${baseSeed})`, () => {
  it("SPLINE(2^a·x, y, 2^a·t) = SPLINE(x, y, t), and INTERP the same", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const count = 2 + Math.floor(random() * (MOST_POINTS - 1));
      const points = { xs: risingXs(random, count), ys: spanningYs(random, count) };
      const t = pick(random, points.xs) + between(random, -1, 1) * ((points.xs.at(-1) ?? 0) - (points.xs[0] ?? 0));
      const a = shiftFor(random, [...points.xs, t]);
      const scaled = { xs: shiftedBy(points.xs, a), ys: points.ys };
      const label = `seed ${baseSeed}: ${JSON.stringify({ points, t, a })}`;
      assertShifts(`INTERP ${label}`, interpolatedAt(points, t), interpolatedAt(scaled, timesPowerOfTwo(t, a)), 0);
      BOUNDARIES.forEach((boundary) =>
        assertShifts(`SPLINE ${boundary} ${label}`, splineAt(points, t, boundary), splineAt(scaled, timesPowerOfTwo(t, a), boundary), 0),
      );
    });
  });
});
