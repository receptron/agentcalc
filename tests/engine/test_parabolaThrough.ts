// SPLINE over three known points under not-a-knot: the parabola through them (parabolaThrough.ts), against
// the exact parabola in rational arithmetic. Generated cases print their seed; rerun one with PARABOLA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parabolaAt } from "../../src/engine/functions/parabolaThrough.ts";
import { splineAt } from "../../src/engine/functions/interpolation-math.ts";
import type { KnownPoints } from "../../src/engine/functions/knownPoints.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { absolute, atMostRational, dividedBy, minus, plus, rationalOf, times, type Rational } from "./exactRational.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const GENERATED_CASES = 3000;
const SMALLEST_NORMAL = 2 ** -1022;
// The worst generated case measured is about three of these; the margin keeps the bound from being the test.
const BOUND_MULTIPLE = 8;

/** The parabola through the three points at x, exactly. */
function exactParabola({ xs, ys }: KnownPoints, x: number): Rational {
  const [x0, x1, x2, y0, y1, y2, at] = [...xs, ...ys, x].map(rationalOf);
  if (!x0 || !x1 || !x2 || !y0 || !y1 || !y2 || !at) throw new Error("three known points and an x");
  const [first, second] = [dividedBy(minus(y1, y0), minus(x1, x0)), dividedBy(minus(y2, y1), minus(x2, x1))];
  const curvature = dividedBy(minus(second, first), minus(x2, x0));
  return plus(y0, times(minus(at, x0), plus(first, times(curvature, minus(at, x1)))));
}

const value = (values: readonly number[], i: number): number => values[i] ?? 0;

/** The size the Newton form's rounding scales with, from the known point nearest x:
 *  |y| + |x − x_k|·(|slope| + (|slope₀₁| + |slope₁₂|)/(x₂ − x₀)·|x − x_j|). */
function roundingScale({ xs, ys }: KnownPoints, x: number): number {
  const slope = (from: number, to: number): number => (value(ys, to) - value(ys, from)) / (value(xs, to) - value(xs, from));
  const nearest = [0, 1, 2].reduce((best, i) => (Math.abs(x - value(xs, i)) < Math.abs(x - value(xs, best)) ? i : best), 0);
  const partner = nearest === 1 ? (x < value(xs, 1) ? 0 : 2) : 1;
  const bend = (Math.abs(slope(0, 1)) + Math.abs(slope(1, 2))) / (value(xs, 2) - value(xs, 0));
  const reach = Math.abs(x - value(xs, nearest));
  return Math.abs(value(ys, nearest)) + reach * (Math.abs(slope(nearest, partner)) + bend * Math.abs(x - value(xs, partner)));
}

const between = (random: Random, low: number, high: number): number => low + (high - low) * random();

/** Three rising x at some decade, unevenly spaced; y at another; an x inside, outside or at a known one. */
function anyThree(random: Random): { points: KnownPoints; x: number } {
  const [xScale, yScale] = [10 ** Math.round(between(random, -30, 30)), 10 ** Math.round(between(random, -30, 30))];
  const start = between(random, -10, 10) * xScale;
  const xs = [1, 2, 3].reduce<number[]>((rising) => [...rising, (rising.at(-1) ?? start) + between(random, 0.01, 5) * xScale], []);
  const ys = xs.map(() => (random() < 0.2 ? 0 : between(random, -10, 10) * yScale));
  const span = value(xs, 2) - value(xs, 0);
  return {
    points: { xs, ys },
    x: pick(random, [between(random, value(xs, 0), value(xs, 2)), value(xs, 0) - 3 * random() * span, value(xs, 2) + 3 * random() * span, ...xs]),
  };
}

/** Two known x close together and an x far past them: where solving for slopes and evaluating a cubic piece lost digits. */
function closePair(random: Random): { points: KnownPoints; x: number } {
  const span = 10 ** Math.round(between(random, -10, 15));
  const middle = between(random, 0.3, 0.7) * span;
  const xs = [between(random, -1, 0) * span, middle, middle + between(random, 1e-6, 0.1) * span];
  const ys = xs.map(() => between(random, -10, 10) * 10 ** Math.round(between(random, -10, 10)));
  return { points: { xs, ys }, x: value(xs, 2) + between(random, 0, 3) * span };
}

const isNormalOrZero = (answer: number): boolean => answer === 0 || (Number.isFinite(answer) && Math.abs(answer) >= SMALLEST_NORMAL);

function assertNearExact(points: KnownPoints, x: number, label: string): void {
  const answer = splineAt(points, x, "not-a-knot");
  const scale = roundingScale(points, x);
  if (typeof answer !== "number" || !isNormalOrZero(answer) || !isNormalOrZero(scale)) return;
  const error = absolute(minus(rationalOf(answer), exactParabola(points, x)));
  const allowed = BOUND_MULTIPLE * Number.EPSILON * scale;
  assert.ok(atMostRational(error, rationalOf(allowed)), `${label}: ${JSON.stringify({ points, x, answer })}`);
}

describe("parabolaAt", () => {
  it("is the parabola through the points, inside and outside them", () => {
    const points = { xs: [0, 1, 3], ys: [1, 2, 10] };
    assert.deepEqual(
      [0.5, 2, 4, -1].map((x) => parabolaAt(points, x)),
      [1.25, 5, 17, 2],
    );
  });

  it("answers a known x's own y exactly, and a line through collinear points", () => {
    const points = { xs: [0.1, 0.7, 2.3], ys: [-3.3, 1e-9, 4.4e7] };
    points.xs.forEach((x, i) => assert.equal(parabolaAt(points, x), points.ys[i]));
    assert.deepEqual(
      [-2, 1.5, 10].map((x) => parabolaAt({ xs: [0, 1, 4], ys: [1, 3, 9] }, x)),
      [-3, 4, 21],
    );
  });

  it("answers 0 for all-zero y, and NaN for an x that is not a number", () => {
    assert.ok(Object.is(parabolaAt({ xs: [1, 2, 3], ys: [0, 0, 0] }, 7), 0));
    assert.ok(Number.isNaN(parabolaAt({ xs: [1, 2, 3], ys: [1, 4, 9] }, Number.NaN)));
  });

  it("starts from the earlier of two known points the x asked is equally near", () => {
    assert.equal(parabolaAt({ xs: [0, 2, 4], ys: [0, 4, 16] }, 1), 1);
    assert.equal(parabolaAt({ xs: [0, 2, 4], ys: [0, 4, 16] }, 3), 9);
  });
});

describe("SPLINE over three points under not-a-knot", () => {
  it("answers as scipy's parabola, and errors as before for points it cannot use", () => {
    assert.equal(formulaValue("=SPLINE(2,{0;1;3},{1;2;10})"), 5);
    assert.equal(formulaValue("=SPLINE(2,{0;1;1},{1;2;10})"), "#NUM!");
    assert.equal(formulaValue("=SPLINE(2,{0;1;3},{1;2})"), "#N/A");
  });

  it("is near the exact parabola for two close known x asked far past them (seeds 851115 and 481333 of the scaling test)", () => {
    const first = { xs: [-2355365098153707, 1436131285468581.5, 1455064803522545.25], ys: [143500685.2261722, 539743156.1723351, 546396544.2031622] };
    const second = { xs: [-683240872696507776, -292235674577299584, -290885127022164032], ys: [-61238.53614553809, -18393.12710799277, 86019.76232603192] };
    assertNearExact(first, 3777864950073272, "seed 851115");
    assertNearExact(second, 4301879572051456, "seed 481333");
  });
});

const baseSeed = Number(process.env["PARABOLA_SEED"] ?? Date.now() % 1_000_000);

describe(`SPLINE over three points is the exact parabola within its rounding (seed ${baseSeed})`, () => {
  it("over points at any scale, and close pairs asked far away", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { points, x } = random() < 0.5 ? anyThree(random) : closePair(random);
      assertNearExact(points, x, `seed ${baseSeed}`);
    });
  });
});
