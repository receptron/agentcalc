// WHITTAKER: worked examples and refusals. Reference values are in test_whittakerReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";
import { differenceWeights, fitsWorkLimit, solverFor, whittaker } from "../../src/engine/functions/whittaker-math.ts";

// A large λ only approaches its limit, and its band system loses digits on the way.
const LIMIT_AGREEMENT = 1e-3;
// A line of values up to 100 through the polynomial limit, to about nine digits.
const LINE_AGREEMENT = 1e-7;
// Accuracy relative to the largest value, through rotations of a large λ.
const LARGEST_VALUE_AGREEMENT = 1e-10;
// Exact answers rounded through a few solver steps.
const SOLVE_AGREEMENT = 1e-12;
// The polynomial limit by another basis than numpy's.
const SCIPY_AGREEMENT = 1e-9;
const near = (actual: unknown, expected: number): void => assert.ok(Math.abs(Number(actual) - expected) < LIMIT_AGREEMENT, `${String(actual)} vs ${expected}`);
const relativelyNear = (actual: unknown, expected: number): void =>
  assert.ok(Math.abs(Number(actual) - expected) <= SOLVE_AGREEMENT * Math.abs(expected), `${String(actual)} vs ${expected}`);
const column = (formula: string): unknown[] => spilledBeside(formula, [[0]]).map((row) => row[0]);

describe("WHITTAKER", () => {
  it("returns the values unchanged at λ 0 and a straight line through them as λ grows", () => {
    assert.deepEqual(spilledBeside("=WHITTAKER({1;3;2;5}, 0)", [[0]]), [[1], [3], [2], [5]]);
    spilledBeside("=WHITTAKER({1;3;2;5}, 1E12)", [[0]]).forEach((row, i) => near(row[0], 1.1 + 1.1 * i));
  });

  it("keeps a series that is already a line at order 2, along a row", () => {
    assert.deepEqual(
      spilledBeside("=WHITTAKER({2,4,6,8,10}, 50)", [[0]])[0]?.map((value) => Math.round(Number(value) * 1e9) / 1e9),
      [2, 4, 6, 8, 10],
    );
  });

  it("smooths towards the mean at order 1", () => {
    spilledBeside("=WHITTAKER({1;5;1;5}, 1E12, 1)", [[0]]).forEach((row) => near(row[0], 3));
  });

  it("keeps a quadratic at order 3, a line at a large λ, and the polynomial limit where λ swamps the identity", () => {
    column("=WHITTAKER({1;4;9;16}, 1, 3)").forEach((value, i) => relativelyNear(value, (i + 1) ** 2));
    column("=WHITTAKER(SEQUENCE(40, 1, 1, 0), 1, 28)").forEach((value) => relativelyNear(value, 1));
    column("=WHITTAKER({1;1;1;1}, 1E16)").forEach((value) => relativelyNear(value, 1));
    const squares = column("=WHITTAKER({1;4;9;16}, 1E20, 3)");
    assert.equal(squares.length, 4);
    squares.forEach((value, i) => relativelyNear(value, (i + 1) ** 2));
    column("=WHITTAKER({-1;2;5}, 2E15)").forEach((value, i) => relativelyNear(value, 3 * i - 1));
    [
      ["SEQUENCE(100)", "1", "60"],
      ["SEQUENCE(100)", "1E40", "20"],
    ].forEach(([values, lambda, order]) => {
      const line = column(`=WHITTAKER(${values}, ${lambda}, ${order})`);
      assert.equal(line.length, 100);
      line.forEach((value, i) => assert.ok(Math.abs(Number(value) - (i + 1)) <= LINE_AGREEMENT, `${order}: ${String(value)}`));
    });
  });
});

describe("WHITTAKER's range and limits", () => {
  it("keeps values at both ends of the number range", () => {
    assert.deepEqual(column("=WHITTAKER({1.5E308;1.5E308}, 1, 1)"), [1.5e308, 1.5e308]);
    assert.deepEqual(column("=WHITTAKER({5E-324;5E-324}, 1, 1)"), [5e-324, 5e-324]);
    assert.deepEqual(
      column("=WHITTAKER(SEQUENCE(4, 1, 1.7976931348623157E308, 0), 2)"),
      Array.from({ length: 4 }, () => Number.MAX_VALUE),
    );
    relativelyNear(column("=WHITTAKER({1E308;0;0}, 1E-200, 1)")[2], 1e-92);
    relativelyNear(column("=WHITTAKER({1E308;0;0;0}, 1E-200, 1)")[3], 1e-292);
    const nearMax = column("=WHITTAKER({1.7E308;-1.7E308;1.7E308}, 1, 2)");
    assert.equal(nearMax.length, 3);
    nearMax.forEach((value, i) => relativelyNear(value, i === 1 ? 1.7e308 / 7 : (1.7e308 / 7) * 3));
    const peak = column("=WHITTAKER({1.7976931348623157E308;1.7976931348623155E308;1.7976931348623157E308}, 1, 2)");
    assert.equal(peak.length, 3);
    peak.forEach((value) => relativelyNear(value, Number.MAX_VALUE));
    const tail = column("=WHITTAKER({1E308;0;0;0}, 1E-20, 2)");
    [1e308, 2e288, -1e288, -4e268].forEach((expected, i) => relativelyNear(tail[i], expected));
    const reversed = column("=WHITTAKER({0;0;0;1E308}, 1E-20, 2)");
    [-4e268, -1e288, 2e288, 1e308].forEach((expected, i) => relativelyNear(reversed[i], expected));
    assert.deepEqual(column("=WHITTAKER({3E-320;1E-320;0;2E-320}, 0.7, 2)"), [2.504e-320, 1.3206e-320, 8.46e-321, 1.329e-320]);
    const [high, low] = column("=WHITTAKER({1.7976931348623157E308;1.7976931348623155E308}, 4, 1)");
    relativelyNear(high, Number.MAX_VALUE);
    relativelyNear(low, Number.MAX_VALUE);
    const [first, second] = column("=WHITTAKER({1E308;-1E308}, 1, 1)");
    relativelyNear(first, 1e308 / 3);
    relativelyNear(second, -1e308 / 3);
  });
});

describe("WHITTAKER's solver choice", () => {
  const nextAbove = (power: number): number => power + power * Number.EPSILON;
  it("switches solver where λ itself crosses each power of two, and at scipy's λ·ε of 8", () => {
    assert.equal(solverFor(2 ** -2, 1), "factored");
    assert.equal(solverFor(nextAbove(2 ** -2), 1), "rotated");
    assert.equal(solverFor(2 ** -32, 16), "factored");
    assert.equal(solverFor(nextAbove(2 ** -32), 16), "rotated");
    assert.equal(solverFor(2 ** 32, 16), "rotated");
    assert.equal(solverFor(nextAbove(2 ** 32), 16), "polynomial");
    assert.equal(solverFor(2 ** 55, 1), "rotated");
    assert.equal(solverFor(nextAbove(2 ** 55), 1), "polynomial");
    assert.equal(solverFor(5e-324, 600), "polynomial");
  });

  it("answers scipy's limit past either cut, and keeps that limit accurate at a high order", () => {
    const impulse = (length: number, at: number): number[] => Array.from({ length }, (_, i) => (i === at ? 1 : 0));
    assert.ok((whittaker(impulse(100, 50), 2 ** 32, 16)[50] ?? 0) > 0.15);
    assert.ok(Math.abs((whittaker(impulse(100, 50), nextAbove(2 ** 32), 16)[50] ?? 0) - 0.09929314712573724) < SCIPY_AGREEMENT);
    const cosine = Array.from({ length: 10_000 }, (_, i) => Math.cos((2 * Math.PI * i) / 9999));
    assert.ok(Math.abs((whittaker(cosine, 1e17, 3)[0] ?? 0) - 1.5195059027477098) < SCIPY_AGREEMENT);
    assert.ok(Math.abs((whittaker(impulse(61, 30), 1, 60)[30] ?? 0) - 0.8552344413446412) < SCIPY_AGREEMENT);
  });

  it("keeps order 1 within the values' range, and the tails below a huge plateau", () => {
    const max = Number.MAX_VALUE;
    [max, 1.7976931348623155e308, 1.7976931348623152e292].forEach((expected, i) => relativelyNear(whittaker([max, max, 0], 1e-16, 1)[i], expected));
    const falling = [max, 1.797693134860518e308, 1.7976931348569225e296, 1.797693134855125e284];
    falling.forEach((expected, i) => relativelyNear(whittaker([max, max, 0, 0], 1e-12, 1)[i], expected));
    falling.forEach((expected, i) => relativelyNear(whittaker([0, 0, max, max], 1e-12, 1)[3 - i], expected));
    const plateau = whittaker([...Array.from({ length: 64 }, () => max), 0], 1, 1);
    assert.ok(plateau.every((value) => value >= 0 && value <= max));
    [1.6355952460129648e308, 1.3733153523501121e308, 6.866576761750561e307].forEach((expected, i) => relativelyNear(plateau[62 + i], expected));
  });
});

describe("WHITTAKER's overflow retries", () => {
  const max = Number.MAX_VALUE;
  it("solves huge values unshifted first, so a normal tail is kept, in both directions", () => {
    relativelyNear(whittaker([1e308, 0, 0, 0], 1e-205, 1)[3], 1.0000000000000001e-307);
    relativelyNear(whittaker([0, 0, 0, 1e308], 1e-205, 1)[0], 1.0000000000000001e-307);
    const plateau = [Number.MAX_VALUE, Number.MAX_VALUE, ...Array.from({ length: 41 }, () => 0)];
    relativelyNear(whittaker(plateau, 1e-15, 1)[42], 1.797693134862174e-307);
    relativelyNear(whittaker([...plateau].reverse(), 1e-15, 1)[0], 1.797693134862174e-307);
    const rotatedPlateau = [...Array.from({ length: 2858 }, () => 0), ...Array.from({ length: 64 }, () => Number.MAX_VALUE)];
    relativelyNear(whittaker(rotatedPlateau, 4, 1)[0], 8.654178244772477e-307);
    relativelyNear(whittaker([...rotatedPlateau].reverse(), 4, 1)[2921], 8.654178244772477e-307);
  });

  it("retries only the cells that overflowed, and keeps a genuine overflow", () => {
    const expected = [max, 1.7976931348623155e308, 2.157231761834778e292, -7.190772539449257e291, -2.013416311045792e276, 2.8763090157797016e275];
    const smooth = whittaker([max, max, 0, 0, 0, 0], 4e-17, 2);
    expected.forEach((value, i) => relativelyNear(smooth[i], value));
    const reversed = whittaker([0, 0, 0, 0, max, max], 4e-17, 2);
    expected.forEach((value, i) => relativelyNear(reversed[5 - i], value));
    assert.equal(Number.isFinite(whittaker([max, max, 0, 0, 0, 0], 1e-12, 2)[0]), false);
  });

  it("takes order 1's limit as the mean, however the values cancel", () => {
    whittaker([1e20, 1, -1e20], 1e17, 1).forEach((value) => relativelyNear(value, 1 / 3));
    whittaker([-1e20, 1, 1e20], 1e17, 1).forEach((value) => relativelyNear(value, 1 / 3));
    relativelyNear(whittaker([1e20, 1, -1e20], 1e17, 2)[1], 1 / 3);
    relativelyNear(whittaker([1e20, 0, 1, 0, -1e20], 1e17, 2)[2], 0.2);
    assert.deepEqual(whittaker([1e20, -2e20, 1e20, 0], 1e17, 2), [0, 0, 0, 0]);
    assert.deepEqual(
      whittaker([1, -1, 3 * Number.MIN_VALUE, 0, 0], 1e17, 1),
      Array.from({ length: 5 }, () => Number.MIN_VALUE),
    );
    const max = Number.MAX_VALUE;
    [
      [max, max, -max, -max, 1e-306],
      [max, -max, max, -max, 1e-306],
    ].forEach((values) => whittaker(values, 1e17, 1).forEach((value) => relativelyNear(value, 2e-307)));
    const long = whittaker(
      Array.from({ length: 200_000 }, (_, at) => at),
      1e17,
      1,
    );
    long.forEach((value) => relativelyNear(value, 199_999 / 2));
    const balanced = [...Array.from({ length: 4 }, () => 1e20), ...Array.from({ length: 4 }, () => -1e20)];
    assert.deepEqual(
      whittaker(balanced, 1e17, 1),
      Array.from({ length: 8 }, () => 0),
    );
  });
});

describe("WHITTAKER's centre near the largest number", () => {
  const max = Number.MAX_VALUE;
  it("keeps a polynomial the penalty leaves alone, and still finds an overflow within a solve's error", () => {
    const top = 2 ** 1023 * (2 - 2 ** -39);
    const line = whittaker(
      Array.from({ length: 129 }, (_, at) => top * (1 - at / 64)),
      1e12,
      4,
    );
    relativelyNear(line[0], top);
    relativelyNear(line[128], -top);
    const quadratic = Array.from({ length: 33 }, (_, at) => top * (1 - 2 * (at / 16 - 1) ** 2));
    const smoothQuadratic = whittaker(quadratic, 1e12, 4);
    assert.ok(smoothQuadratic.every(Number.isFinite));
    smoothQuadratic.forEach((value, at) => assert.ok(Math.abs(value - (quadratic[at] ?? 0)) <= LARGEST_VALUE_AGREEMENT * top, `${at}: ${value}`));
    const pastLargest = Array.from({ length: 129 }, (_, at) => max * (1 - at / 128 + (at === 1 ? 2 ** -37 : 0)));
    assert.equal(Number.isFinite(whittaker(pastLargest, 1e12, 4)[0]), false);
    const near = max * (1 - 2 ** -22);
    const steps = [...Array.from({ length: 36 }, () => near), ...Array.from({ length: 49 }, () => -near), ...Array.from({ length: 15 }, () => near)];
    whittaker(steps, 1e-30, 3).forEach((value, at) => relativelyNear(value, steps[at] ?? 0));
  });
});

describe("WHITTAKER's cells near the largest number", () => {
  const max = Number.MAX_VALUE;
  it("keeps the cells a downshift solves, where the direct solve overflowed only the first", () => {
    const smooth = whittaker([max, max, 0], 1e-12, 2);
    assert.equal(Number.isFinite(smooth[0]), false);
    relativelyNear(smooth[1], 1.7976931348587204e308);
    relativelyNear(smooth[2], 1.7976931348515296e296);
  });

  it("solves a near-constant series about its least-squares polynomial where the downshift still overflows", () => {
    const values = Array.from({ length: 20 }, (_, i) => max * (1 - 2 ** -40 * (((i * 7) % 11) / 11)));
    const exact = [
      1.797693134862176e308, 1.7976931348616695e308, 1.7976931348613998e308, 1.7976931348613016e308, 1.7976931348613178e308, 1.797693134861401e308,
      1.7976931348615122e308, 1.7976931348616212e308, 1.7976931348617058e308, 1.7976931348617519e308, 1.7976931348617529e308, 1.7976931348617098e308,
      1.7976931348616303e308, 1.7976931348615291e308, 1.7976931348614276e308, 1.797693134861353e308, 1.7976931348613385e308, 1.7976931348614236e308,
      1.7976931348616523e308, 1.797693134862074e308,
    ];
    const smooth = whittaker(values, 1e8, 6);
    exact.forEach((value, i) => relativelyNear(smooth[i], value));
  });

  it("keeps order 1 within the values' range near the largest number", () => {
    const values = [1.7976931348623153e308, 1.7976931348623137e308, 1.7976931348623153e308];
    whittaker(values, 0.001, 1).forEach((value) => assert.ok(value <= (values[0] ?? 0), String(value)));
    const [upper, lower] = [1.7976922776554292e308, -1.5e308];
    whittaker([upper, lower], 1e-40, 1).forEach((value) => assert.ok(value <= upper && value >= lower, String(value)));
    whittaker([-upper, -lower], 1e-40, 1).forEach((value) => assert.ok(value >= -upper && value <= -lower, String(value)));
    whittaker([1, 1, 1, 1, 1, 1, 0], 0.001, 1).forEach((value) => assert.ok(value <= 1 && value >= 0, String(value)));
    whittaker([-1, -1, -1, -1, -1, -1, 0], 0.001, 1).forEach((value) => assert.ok(value >= -1 && value <= 0, String(value)));
  });
});

describe("WHITTAKER's work and arguments", () => {
  it("answers λ 0 at any order, and refuses work past its limit", () => {
    const longOrderOne = whittaker(
      Array.from({ length: 200_000 }, (_, at) => at),
      1,
      1,
    );
    assert.equal(longOrderOne.length, 200_000);
    assert.ok(longOrderOne.every(Number.isFinite));
    assert.equal(fitsWorkLimit(400, 99), true);
    assert.equal(fitsWorkLimit(401, 99), false);
    assert.deepEqual(
      column("=WHITTAKER(SEQUENCE(601), 0, 600)"),
      Array.from({ length: 601 }, (_, at) => at + 1),
    );
    expectAll([["=WHITTAKER(SEQUENCE(1001), 1E-300, 99)", "#NUM!"]]);
  });

  it("reads its arguments in order", () => {
    expectAll([
      ["=WHITTAKER({1,2;3,4}, 1)", "#VALUE!"],
      ["=WHITTAKER(NA(), 1/0, -1)", "#N/A"],
      ["=WHITTAKER({1;2;3}, 1/0, NA())", "#DIV/0!"],
      ["=WHITTAKER({1;2;3}, -1, NA())", "#N/A"],
    ]);
    assert.deepEqual(spilledBeside("=WHITTAKER(A1:A3, 1)", [[1], [""], [3]]), [["#VALUE!"]]);
    assert.deepEqual(column("=WHITTAKER({1;2;3}, , 1)"), [1, 2, 3]);
  });

  it("refuses a negative λ, an order that is not whole or not below the count, and text", () => {
    expectAll([
      ["=WHITTAKER({1;2;3}, -1)", "#NUM!"],
      ["=WHITTAKER({1;2;3}, 1, 1.5)", "#NUM!"],
      ["=WHITTAKER({1;2;3}, 1, 0)", "#NUM!"],
      ["=WHITTAKER({1;2;3}, 1, 3)", "#NUM!"],
      ['=WHITTAKER({1;"a";3}, 1)', "#VALUE!"],
    ]);
  });
});

describe("differenceWeights", () => {
  it("answers the signed binomial coefficients", () => {
    assert.deepEqual(differenceWeights(1), [-1, 1]);
    assert.deepEqual(differenceWeights(3), [-1, 3, -3, 1]);
  });
});
