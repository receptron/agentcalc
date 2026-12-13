// INTERP and SPLINE, each rule both ways, and properties that hold for any known points. Rerun a
// generated case with INTERPOLATION_SEED=<seed>.
//
// The expected values come from numpy 2.5.2 and scipy 1.18.1:
//   python3 -c "import numpy as np; from scipy.interpolate import CubicSpline as C
//     print(np.interp([2.5,0,5,2,3],[1,2,3],[3,2,0]).tolist())
//     print(C([0,1,2,3],[0,1,8,27])([1.5,-1,4]).tolist(), C([0,1,2,3],[0,1,8,27],bc_type='natural')([1.5,-1,4]).tolist())
//     print(C([0,1,3],[1,2,10])([2,4]).tolist(), C([0,2],[1,5])([1,3]).tolist(), C([0,2],[1,5],bc_type='natural')([1,3]).tolist(),
//       C([0,1,3],[1,2,10],bc_type='natural')([2]).tolist())
//     print(np.interp([7],[4],[9]).tolist())"
// prints [1.0, 3.0, 0.0, 2.0, 0.0] / [3.375, -1.0, 64.0] [3.15, -0.9999999999999996, 46.0] /
// [5.0, 17.0] [3.0, 7.0] [3.0, 7.0] [5.25] / [9.0].

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { interpolatedAt, splineAt, type SplineBoundary } from "../../src/engine/functions/interpolation-math.ts";
import type { KnownPoints } from "../../src/engine/functions/knownPoints.ts";
import { solveTridiagonal } from "../../src/engine/functions/tridiagonal.ts";
import { NUM_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas } from "./pandasReference.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const close = (actual: CellValue, expected: number, label: string): void =>
  assert.ok(typeof actual === "number" && closeToPandas(actual, expected), `${label}: ${String(actual)} vs ${expected}`);

const KNOWN = [
  [1, 3],
  [2, 2],
  [3, 0],
];

describe("INTERP", () => {
  it("answers numpy's interp: linear between the known points, the end values outside them", () => {
    [
      [2.5, 1],
      [0, 3],
      [5, 0],
      [2, 2],
      [3, 0],
    ].forEach(([x, expected]) => close(formulaValue(`=INTERP(${x},{1;2;3},{3;2;0})`), expected ?? 0, `x ${x}`));
    close(formulaValue("=INTERP(7,{4},{9})"), 9, "one known point");
  });

  it("answers each x of a range or array, laid out as the x are", () => {
    assert.deepEqual(
      spilledBeside(
        "=INTERP(D1:D3,A1:A3,B1:B3)",
        KNOWN.map(([x, y], row) => [x ?? 0, y ?? 0, "", [2.5, 0, 5][row] ?? 0]),
      ).flat(),
      [1, 3, 0],
    );
    assert.deepEqual(spilledBeside("=INTERP({1.5,2.5},A1:A3,B1:B3)", KNOWN), [[2.5, 1]]);
  });

  it("refuses known x that do not rise strictly, and known x and y of different lengths", () => {
    assert.equal(formulaValue("=INTERP(2,{1;3;2},{1;2;3})"), "#NUM!");
    assert.equal(formulaValue("=INTERP(2,{1;2;2},{1;2;3})"), "#NUM!");
    assert.equal(formulaValue("=INTERP(2,{3;2;1},{1;2;3})"), "#NUM!");
    assert.equal(formulaValue("=INTERP(2,{1;2;3},{1;2})"), "#N/A");
  });
});

describe("INTERP", () => {
  it("reads known points as a series: text that is a number counts, a blank or other text is #VALUE!, an error cell is that error", () => {
    close(formulaValue('=INTERP(2.5,{"1";"2";"3"},{"3";"2";"0"})'), 1, "numbers as text");
    close(formulaValue('=SPLINE(1.5,{"0";1;2;3},{0;1;8;"27"})'), 3.375, "numbers as text");
    assert.equal(
      spilledBeside("=INTERP(2,A1:A3,B1:B3)", [
        [1, 3],
        ["", 2],
        [3, 0],
      ])[0]?.[0],
      "#VALUE!",
    );
    assert.equal(
      spilledBeside("=INTERP(2,A1:A3,B1:B3)", [
        [1, 3],
        [2, "x"],
        [3, 0],
      ])[0]?.[0],
      "#VALUE!",
    );
    assert.equal(formulaValue("=INTERP(2,{1;2;3},{1;#DIV/0!;3})"), "#DIV/0!");
    assert.equal(formulaValue("=INTERP(2,{1,2;3,4},{1;2;3;4})"), "#VALUE!");
  });

  it("reads x as FORECAST does: an error is the answer, text is #VALUE!, a blank cell 0", () => {
    assert.equal(formulaValue("=INTERP(1/0,{1;2;3},{3;2;0})"), "#DIV/0!");
    assert.equal(formulaValue('=INTERP("a",{1;2;3},{3;2;0})'), "#VALUE!");
    close(formulaValue('=INTERP("2.5",{1;2;3},{3;2;0})'), 1, "number as text");
    assert.deepEqual(
      spilledBeside("=INTERP(D1:D3,A1:A3,B1:B3)", [
        [1, 3, "", "=NA()"],
        [2, 2, "", 2.5],
        [3, 0, "", ""],
      ]).flat(),
      ["#N/A", 1, 3],
    );
  });

  it("answers between y, though the slope between them passes the largest number; no points are #NUM!", () => {
    close(interpolatedAt({ xs: [0, 1e-300], ys: [0, 1e300] }, 5e-301), 5e299, "slope 1E600");
    assert.deepEqual(interpolatedAt({ xs: [], ys: [] }, 1), NUM_ERROR);
  });
});

describe("SPLINE", () => {
  it("answers scipy's CubicSpline, not-a-knot unless natural is asked, extended past the ends", () => {
    close(formulaValue("=SPLINE(1.5,{0;1;2;3},{0;1;8;27})"), 3.375, "not-a-knot");
    close(formulaValue('=SPLINE(1.5,{0;1;2;3},{0;1;8;27},"not-a-knot")'), 3.375, "not-a-knot named");
    close(formulaValue('=SPLINE(1.5,{0;1;2;3},{0;1;8;27},"NATURAL")'), 3.15, "natural");
    close(formulaValue("=SPLINE(-1,{0;1;2;3},{0;1;8;27})"), -1, "before the first point");
    close(formulaValue("=SPLINE(4,{0;1;2;3},{0;1;8;27})"), 64, "after the last point");
    close(formulaValue('=SPLINE(4,{0;1;2;3},{0;1;8;27},"natural")'), 46, "natural after the last point");
  });

  it("is the line through two points, and under not-a-knot the parabola through three, as scipy", () => {
    close(formulaValue("=SPLINE(3,{0;2},{1;5})"), 7, "two points");
    close(formulaValue('=SPLINE(1,{0;2},{1;5},"natural")'), 3, "two points natural");
    close(formulaValue("=SPLINE(2,{0;1;3},{1;2;10})"), 5, "parabola");
    close(formulaValue("=SPLINE(4,{0;1;3},{1;2;10})"), 17, "parabola outside");
    close(formulaValue('=SPLINE(2,{0;1;3},{1;2;10},"natural")'), 5.25, "three points natural");
  });

  it("refuses one point, unsorted or repeated x, different lengths and a boundary it does not know", () => {
    assert.equal(formulaValue("=SPLINE(1,{1},{2})"), "#NUM!");
    assert.equal(formulaValue("=SPLINE(1,{0;2;1;3},{1;2;3;4})"), "#NUM!");
    assert.equal(formulaValue("=SPLINE(1,{0;1;1;3},{1;2;3;4})"), "#NUM!");
    assert.equal(formulaValue("=SPLINE(1,{0;1;2},{1;2})"), "#N/A");
    assert.equal(formulaValue('=SPLINE(1,{0;1;2},{1;2;3},"clamped")'), "#VALUE!");
    assert.equal(formulaValue("=SPLINE(1,{0;1;2},{1;2;3},1)"), "#VALUE!");
    assert.equal(formulaValue("=SPLINE(1,{0;1;2},{1;2;3},1/0)"), "#DIV/0!");
  });

  it("answers each x of a range, and reads the known points as INTERP does", () => {
    const [answers = []] = spilledBeside("=SPLINE({1.5,-1},A1:A4,B1:B4)", [
      [0, 0],
      [1, 1],
      [2, 8],
      [3, 27],
    ]);
    [3.375, -1].forEach((expected, i) => close(answers[i] ?? "", expected, `x ${i}`));
    assert.equal(
      spilledBeside("=SPLINE(1,A1:A3,B1:B3)", [
        [0, 1],
        ["", 2],
        [3, 0],
      ])[0]?.[0],
      "#VALUE!",
    );
  });
});

describe("solveTridiagonal", () => {
  it("solves a system whose pivots need a row swap", () => {
    // [[1, 4, 0], [5, 1, 2], [0, 3, 1]] · [1, 2, 3] = [9, 13, 9]
    const solution = solveTridiagonal({ lower: [0, 5, 3], diagonal: [1, 1, 1], upper: [4, 2, 0], rhs: [9, 13, 9] });
    [1, 2, 3].forEach((expected, i) => close(solution[i] ?? Number.NaN, expected, `u${i}`));
  });

  it("answers non-finite numbers for a singular system", () => {
    const solution = solveTridiagonal({ lower: [0, 1], diagonal: [1, 1], upper: [1, 0], rhs: [1, 2] });
    assert.ok(
      solution.some((value) => !Number.isFinite(value)),
      JSON.stringify(solution),
    );
  });
});

const baseSeed = Number(process.env["INTERPOLATION_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const LONGEST = 12;
const BOUNDARIES: readonly SplineBoundary[] = ["not-a-knot", "natural"];
const ABSOLUTE = 1e-7;

/** Strictly rising, unevenly spaced x. */
function risingXs(random: Random, count: number): number[] {
  const start = random() * 40 - 20;
  const steps = Array.from({ length: count }, (_, i) => (i === 0 ? 0 : 0.1 + random() * 5));
  return steps.reduce<number[]>((xs, step) => {
    xs.push((xs.at(-1) ?? start) + step);
    return xs;
  }, []);
}

const pointsOf = (xs: number[], rule: (x: number) => number): KnownPoints => ({ xs, ys: xs.map(rule) });

const near = (actual: number | SpreadsheetError, expected: number, label: string): void =>
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) <= ABSOLUTE * Math.max(1, Math.abs(expected)),
    `${label}: ${typeof actual === "number" ? actual : actual.code} vs ${expected}`,
  );

describe(`for generated known points (seed ${baseSeed})`, () => {
  it("both functions pass through every known point", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const points = pointsOf(risingXs(random, 2 + Math.floor(random() * LONGEST)), () => random() * 100 - 50);
      const boundary = pick(random, BOUNDARIES);
      points.xs.forEach((x, i) => {
        near(interpolatedAt(points, x), points.ys[i] ?? 0, `seed ${baseSeed} INTERP`);
        near(splineAt(points, x, boundary), points.ys[i] ?? 0, `seed ${baseSeed} SPLINE ${boundary}`);
      });
    });
  });

  it("a not-a-knot spline through four or more points of a cubic is that cubic, inside and outside them", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const [a, b, c, d] = Array.from({ length: 4 }, () => random() * 4 - 2);
      const cubic = (x: number): number => (((a ?? 0) * x + (b ?? 0)) * x + (c ?? 0)) * x + (d ?? 0);
      const points = pointsOf(risingXs(random, 4 + Math.floor(random() * LONGEST)), cubic);
      const x = (points.xs[0] ?? 0) - 2 + random() * ((points.xs.at(-1) ?? 0) - (points.xs[0] ?? 0) + 4);
      near(splineAt(points, x, "not-a-knot"), cubic(x), `seed ${baseSeed} at ${x}`);
    });
  });

  it("a straight line stays straight under INTERP inside it and under either spline anywhere", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach(() => {
      const [slope, intercept] = [random() * 10 - 5, random() * 100 - 50];
      const line = (x: number): number => slope * x + intercept;
      const points = pointsOf(risingXs(random, 2 + Math.floor(random() * LONGEST)), line);
      const [first, last] = [points.xs[0] ?? 0, points.xs.at(-1) ?? 0];
      const inside = first + random() * (last - first);
      const anywhere = first - 2 + random() * (last - first + 4);
      near(interpolatedAt(points, inside), line(inside), `seed ${baseSeed} INTERP`);
      BOUNDARIES.forEach((boundary) => near(splineAt(points, anywhere, boundary), line(anywhere), `seed ${baseSeed} SPLINE ${boundary}`));
    });
  });

  it("INTERP lies between the known y on either side of x, and is an end y outside them", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: CASES }).forEach(() => {
      const points = pointsOf(risingXs(random, 1 + Math.floor(random() * LONGEST)), () => random() * 100 - 50);
      const [first, last] = [points.xs[0] ?? 0, points.xs.at(-1) ?? 0];
      const x = first - 5 + random() * (last - first + 10);
      const after = points.xs.findIndex((known) => known >= x);
      const sides = after <= 0 ? [after === 0 ? 0 : points.ys.length - 1] : [after - 1, after];
      const ys = sides.map((i) => points.ys[i] ?? 0);
      const answer = interpolatedAt(points, x);
      assert.ok(typeof answer === "number" && answer >= Math.min(...ys) - ABSOLUTE && answer <= Math.max(...ys) + ABSOLUTE, `seed ${baseSeed} at ${x}`);
    });
  });
});
