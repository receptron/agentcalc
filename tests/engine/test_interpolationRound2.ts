// SPLINE's "pchip", "akima" and "makima", SMOOTHSPLINE, ISOTONIC, GRIDDATA and RBF, which Excel and Google
// Sheets do not have. Checked against scipy and scikit-learn themselves (the fixture written by
// tests/tools/generate_interpolation_round2_reference.py), the argument rules both ways, and generated data
// against properties that need no reference: each passes through (or, smoothing, near) the known values,
// PCHIP keeps monotone data monotone, the smoothing spline at lam 0 is the natural spline and leaves a line
// alone, the isotonic fit never falls and keeps the mean, the triangulation is Delaunay, and every 2-D
// method reproduces a plane (the cubic as closely as scipy's gradient estimate settles). Generated cases print their seed; rerun one with INTERPOLATION_ROUND2_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { caseFormula, caseScale, roundTwoCases, type RoundTwoCase } from "./interpolationRound2Cases.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { delaunay, orientation, type Point } from "../../src/engine/functions/delaunay-math.ts";
import { splineAt } from "../../src/engine/functions/interpolation-math.ts";
import { isotonicFit } from "../../src/engine/functions/isotonic-math.ts";
import { localSplineAt, LOCAL_SPLINE_METHODS } from "../../src/engine/functions/monotone-spline-math.ts";
import { scatteredInterpolant } from "../../src/engine/functions/scattered-interpolation-math.ts";
import { gcvScoreAt, smoothingSpline, smoothingSplineAt } from "../../src/engine/functions/smoothing-spline-math.ts";
import { thinPlate, thinPlateAt } from "../../src/engine/functions/thin-plate-math.ts";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const NA_ERROR = "#N/A";
const NUM_ERROR = "#NUM!";
const VALUE_ERROR = "#VALUE!";
// Allowed error against a case's scale. The closed forms and the local methods agree to rounding; the
// smoothing spline and the thin-plate spline solve systems whose conditioning grows with lam and with the
// points' spread; GCV's lam is the end of a parabolic search on a flat score, so it moves the curve further.
const TOLERANCE: Readonly<Record<string, number>> = { SPLINE: 1e-12, ISOTONIC: 1e-12, GRIDDATA: 1e-12, RBF: 1e-11, SMOOTHSPLINE: 1e-11, GCV: 1e-9 };
const GCV_LAM_TOLERANCE = 1e-8;
const GCV_SCORE_TOLERANCE = 1e-12;
const GENERATED_CASES = 60;
const ROUNDING = 1e-9;
// scipy stops refining the cubic's gradients once none moves by more than 1e-6, so a plane comes back only that close.
const GRADIENT_SETTLING = 1e-5;

/** The value, failing the test when it is an error. */
function settled<T>(value: T | SpreadsheetError, label: string): T {
  if (isSpreadsheetErrorValue(value)) assert.fail(`${label}: ${value}`);
  return value;
}

const toleranceOf = (each: RoundTwoCase): number => (each.kind === "SMOOTHSPLINE" && each.lam === undefined ? TOLERANCE["GCV"] : TOLERANCE[each.kind]) ?? 0;

describe("against scipy and scikit-learn", () => {
  it("answers every case of the fixture", () => {
    roundTwoCases().forEach((each) => {
      const formula = caseFormula(each);
      const answer = spilledBeside(formula, [[0]]).flat();
      assert.equal(answer.length, each.expected.length, `${formula}: ${JSON.stringify(answer)}`);
      const allowed = toleranceOf(each) * caseScale(each);
      answer.forEach((cell, index) => {
        const wanted = each.expected[index] ?? null;
        if (wanted === null) return assert.equal(cell, NA_ERROR, `${formula} [${index}]`);
        const off = Math.abs(Number(cell) - wanted);
        assert.ok(typeof cell === "number" && off <= allowed, `${formula} [${index}]: ${String(cell)} vs ${wanted}, off by ${off}, allowed ${allowed}`);
      });
    });
  });

  it("chooses scipy's lam by GCV, at its score", () => {
    roundTwoCases()
      .filter((each) => each.gcvLam !== undefined && each.gcvScore !== undefined)
      .forEach((each) => {
        const points = { xs: each.knownX ?? [], ys: each.knownY ?? [] };
        const spline = settled(smoothingSpline(points), JSON.stringify(points));
        const [lam, score] = [each.gcvLam ?? 0, each.gcvScore ?? 0];
        assert.ok(Math.abs(spline.lam - lam) <= GCV_LAM_TOLERANCE * lam, `lam ${spline.lam} vs ${lam}`);
        assert.ok(Math.abs(gcvScoreAt(points, spline.lam) - score) <= GCV_SCORE_TOLERANCE * score, `score at ${spline.lam}`);
      });
  });
});

describe("SPLINE's local methods", () => {
  it("answers each method in any case, and another word #VALUE!", () => {
    assert.equal(formulaValue('=SPLINE(1.5,{1;2;3},{1;4;9},"PCHIP")'), formulaValue('=SPLINE(1.5,{1;2;3},{1;4;9},"pchip")'));
    assert.equal(formulaValue('=SPLINE(2,{1;2;3},{1;4;9},"Makima")'), 4);
    assert.equal(formulaValue('=SPLINE(2,{1;2;3},{1;4;9},"cubic")'), VALUE_ERROR);
    assert.equal(formulaValue("=SPLINE(2,{1;2;3},{1;4;9},1)"), VALUE_ERROR);
  });

  it("extends PCHIP past the ends and answers #N/A there for Akima", () => {
    assert.equal(formulaValue('=SPLINE(4,{1;2;3},{1;2;3},"pchip")'), 4);
    assert.equal(formulaValue('=SPLINE(4,{1;2;3},{1;2;3},"akima")'), NA_ERROR);
    assert.equal(formulaValue('=SPLINE(0.5,{1;2;3},{1;2;3},"makima")'), NA_ERROR);
    assert.equal(formulaValue('=SPLINE(3,{1;2;3},{1;2;3},"akima")'), 3);
  });

  it("keeps SPLINE's rules on the known points", () => {
    assert.equal(formulaValue('=SPLINE(1.5,{2;1;3},{1;4;9},"pchip")'), NUM_ERROR);
    assert.equal(formulaValue('=SPLINE(1.5,{1;1;3},{1;4;9},"akima")'), NUM_ERROR);
    assert.equal(formulaValue('=SPLINE(1.5,{1;2;3},{1;4},"pchip")'), NA_ERROR);
    assert.equal(formulaValue('=SPLINE(1.5,{1},{1},"pchip")'), NUM_ERROR);
    assert.equal(formulaValue('=SPLINE(1.5,{1;2},{3;5},"akima")'), 4);
    assert.deepEqual(spilledBeside('=SPLINE({1.5;2.5},{1;2;3},{0;1;1},"pchip")', [[0]]).flat().length, 2);
  });
});

describe("SMOOTHSPLINE", () => {
  it("needs five points, a lam of 0 or more, and answers each x", () => {
    assert.equal(formulaValue("=SMOOTHSPLINE(1,{1;2;3;4},{1;2;3;4})"), NUM_ERROR);
    assert.equal(formulaValue("=SMOOTHSPLINE(1,{1;2;3;4;5},{1;2;3;4;5},-1)"), NUM_ERROR);
    assert.equal(formulaValue('=SMOOTHSPLINE(1,{1;2;3;4;5},{1;2;3;4;5},"a")'), VALUE_ERROR);
    assert.equal(formulaValue("=SMOOTHSPLINE(1,{1;2;3;3;5},{1;2;3;4;5})"), NUM_ERROR);
    assert.equal(formulaValue("=SMOOTHSPLINE(1,{1;2;3;4;5},{1;2;3;4})"), NA_ERROR);
    assert.equal(spilledBeside("=SMOOTHSPLINE({1,2,6},{1;2;3;4;5},{2;4;6;8;10})", [[0]]).flat().length, 3);
    assert.equal(formulaValue("=SMOOTHSPLINE(NA(),{1;2;3;4;5},{1;2;3;4;5})"), NA_ERROR);
  });
});

describe("ISOTONIC", () => {
  it("fits along y, with x 1, 2, 3 … when left out, and pools tied x", () => {
    assert.deepEqual(spilledBeside("=ISOTONIC({1;3;2;4})", [[0]]), [[1], [2.5], [2.5], [4]]);
    assert.deepEqual(spilledBeside("=ISOTONIC({1,3,2,4},,FALSE)", [[0]]), [[2.5, 2.5, 2.5, 2.5]]);
    assert.deepEqual(spilledBeside("=ISOTONIC({5;1;3},{2;2;1})", [[0]]), [[3], [3], [3]]);
    assert.equal(formulaValue("=ISOTONIC(7)"), 7);
  });

  it("answers the rules of a series", () => {
    assert.equal(formulaValue("=ISOTONIC({1;2;3},{1;2})"), NA_ERROR);
    assert.equal(formulaValue('=ISOTONIC({1;"a";3})'), VALUE_ERROR);
    assert.equal(formulaValue("=ISOTONIC({1;2},{1;#N/A})"), NA_ERROR);
    assert.equal(formulaValue('=ISOTONIC({1;2},,"x")'), VALUE_ERROR);
  });
});

const TRIANGLE = "{0,0;4,0;0,4}";

describe("GRIDDATA and RBF", () => {
  it("reads points as two columns and answers a column", () => {
    assert.equal(formulaValue(`=GRIDDATA(${TRIANGLE},{0;4;8},{1,1})`), 3);
    assert.deepEqual(spilledBeside(`=GRIDDATA(${TRIANGLE},{0;4;8},{1,1;2,1})`, [[0]]), [[3], [4]]);
    assert.equal(formulaValue("=GRIDDATA({0,0,0;4,0,0;0,4,0},{0;4;8},{1,1})"), VALUE_ERROR);
    assert.equal(formulaValue(`=GRIDDATA(${TRIANGLE},{0;4},{1,1})`), NA_ERROR);
    assert.equal(formulaValue(`=GRIDDATA(${TRIANGLE},{0;4;8},{1,1},"quintic")`), VALUE_ERROR);
    assert.equal(formulaValue(`=RBF(${TRIANGLE},{0;4},{1,1})`), NA_ERROR);
  });

  it("answers #N/A outside the hull for linear and cubic, and the nearest value for nearest", () => {
    assert.equal(formulaValue(`=GRIDDATA(${TRIANGLE},{0;4;8},{5,5})`), NA_ERROR);
    assert.equal(formulaValue(`=GRIDDATA(${TRIANGLE},{0;4;8},{5,5},"cubic")`), NA_ERROR);
    assert.equal(formulaValue(`=GRIDDATA(${TRIANGLE},{0;4;8},{5,1},"nearest")`), 4);
    assert.equal(formulaValue('=GRIDDATA({1,1},{7},{5,1},"nearest")'), 7);
  });

  it("has no triangulation for repeated, collinear or too few points", () => {
    assert.equal(formulaValue("=GRIDDATA({0,0;1,1;2,2},{0;1;2},{1,1})"), NUM_ERROR);
    assert.equal(formulaValue("=GRIDDATA({0,0;0,0;1,0;0,1},{0;1;2;3},{0.2,0.2})"), NUM_ERROR);
    assert.equal(formulaValue("=GRIDDATA({0,0;1,0},{0;1},{0.5,0})"), NUM_ERROR);
    assert.equal(formulaValue("=RBF({0,0;1,1;2,2},{0;1;2},{1,1})"), NUM_ERROR);
    assert.equal(formulaValue(`=RBF(${TRIANGLE},{0;4;8},{1,1},-1)`), NUM_ERROR);
  });
});

const firstSeed = Number(process.env["INTERPOLATION_ROUND2_SEED"] ?? Date.now() % 1_000_000);

const lift = (x: number, y: number): number => x * x + y * y;
const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/** Running sums from `start`, one per step. */
const cumulative = (start: number, steps: readonly number[]): number[] => steps.map((_, i) => start + total(steps.slice(0, i + 1)));

const risingXs = (random: Random, count: number): number[] =>
  cumulative(
    random() * 10 - 5,
    Array.from({ length: count }, () => 0.1 + random() * 3),
  );

/** Positive when p lies inside the circle through the counter-clockwise corners. */
function circleTest(corners: readonly Point[], p: Point): number {
  const [[ax, ay], [bx, by], [cx, cy]] = [0, 1, 2].map((k): Point => [(corners[k]?.[0] ?? 0) - p[0], (corners[k]?.[1] ?? 0) - p[1]]);
  return lift(ax, ay) * (bx * cy - cx * by) - lift(bx, by) * (ax * cy - cx * ay) + lift(cx, cy) * (ax * by - bx * ay);
}

const near = (a: number, b: number, scale: number): boolean => Math.abs(a - b) <= ROUNDING * Math.max(1, scale);

describe(`generated data (seed ${firstSeed}; rerun with INTERPOLATION_ROUND2_SEED)`, () => {
  it("passes the local splines through the known points, and PCHIP keeps rising data rising", () => {
    forTrials(firstSeed, GENERATED_CASES, (random) => {
      const xs = risingXs(random, 2 + Math.floor(random() * 10));
      const ys = cumulative(
        0,
        xs.map(() => random() * 2),
      );
      const method = pick(random, LOCAL_SPLINE_METHODS);
      xs.forEach((x, i) => assert.ok(near(Number(localSplineAt({ xs, ys }, x, method)), ys[i] ?? 0, 10), `${method} at ${x}`));
      const dense = Array.from({ length: 50 }, (_, k) => (xs[0] ?? 0) + ((xs.at(-1) ?? 0) - (xs[0] ?? 0)) * (k / 49)).map((x) =>
        Number(localSplineAt({ xs, ys }, x, "pchip")),
      );
      dense.forEach((value, k) => assert.ok(k === 0 || value >= (dense[k - 1] ?? 0) - ROUNDING, `pchip falls at ${k}`));
    });
  });

  it("makes the smoothing spline at lam 0 the natural spline, and leaves a line alone at any lam", () => {
    forTrials(firstSeed + 1, GENERATED_CASES, (random) => {
      const xs = risingXs(random, 5 + Math.floor(random() * 15));
      const ys = xs.map(() => random() * 20 - 10);
      const asked = (xs[0] ?? 0) - 1 + random() * ((xs.at(-1) ?? 0) - (xs[0] ?? 0) + 2);
      const exact = settled(smoothingSpline({ xs, ys }, 0), "lam 0");
      assert.ok(near(smoothingSplineAt(exact, asked), Number(splineAt({ xs, ys }, asked, "natural")), 100), `lam 0 at ${asked}`);
      const [slope, intercept] = [random() * 4 - 2, random() * 10];
      const line = settled(smoothingSpline({ xs, ys: xs.map((x) => slope * x + intercept) }, random() * 50), "line");
      assert.ok(near(smoothingSplineAt(line, asked), slope * asked + intercept, 100), `line at ${asked}`);
    });
  });

  it("never lets the isotonic fit fall, keeps the mean, and fits the fit to itself", () => {
    forTrials(firstSeed + 2, GENERATED_CASES, (random) => {
      const xs = Array.from({ length: 1 + Math.floor(random() * 30) }, () => Math.floor(random() * 10));
      const ys = xs.map((x) => x + random() * 10 - 5);
      const fit = isotonicFit(xs, ys, true);
      assert.ok(Array.isArray(fit));
      const order = xs.map((_, i) => i).toSorted((a, b) => (xs[a] ?? 0) - (xs[b] ?? 0));
      order.forEach((index, rank) => assert.ok(rank === 0 || (fit[index] ?? 0) >= (fit[order[rank - 1] ?? 0] ?? 0) - ROUNDING));
      assert.ok(near(total(fit), total(ys), 100));
      const refit = isotonicFit(xs, fit, true);
      assert.ok(Array.isArray(refit) && refit.every((value, i) => near(value, fit[i] ?? 0, 10)));
    });
  });
});

describe(`generated data (seed ${firstSeed}; rerun with INTERPOLATION_ROUND2_SEED)`, () => {
  it("triangulates with no point inside a triangle's circle, and reproduces a plane by every 2-D method", () => {
    forTrials(firstSeed + 3, GENERATED_CASES, (random) => {
      const points: Point[] = Array.from({ length: 3 + Math.floor(random() * 30) }, () => [random() * 10, random() * 10]);
      const t = delaunay(points);
      assert.ok(t !== null);
      t.triangles.forEach((triangle) => {
        const corners = triangle.map((i) => points[i] ?? [0, 0]);
        assert.ok(orientation(corners[0], corners[1], corners[2]) > 0, "counter-clockwise");
        points.forEach((p, i) => assert.ok(triangle.includes(i) || circleTest(corners, p) <= ROUNDING, `point ${i} inside a circle`));
      });
      const [a, b, c] = [random() * 4 - 2, random() * 4 - 2, random() * 10];
      const plane = (p: Point): number => a * p[0] + b * p[1] + c;
      const values = points.map(plane);
      const spline = settled(thinPlate(points, values, random() < 0.5 ? 0 : random()), "rbf");
      const centre = t.triangles[0] ?? [0, 0, 0];
      const meanOf = (k: 0 | 1): number => centre.reduce((sum, i) => sum + (points[i]?.[k] ?? 0), 0) / 3;
      const inside: Point = [meanOf(0), meanOf(1)];
      (["linear", "cubic"] as const).forEach((method) => {
        const interpolant = scatteredInterpolant(points, values, method);
        const allowed = (method === "cubic" ? GRADIENT_SETTLING : ROUNDING) * 100;
        assert.ok(typeof interpolant === "function" && Math.abs(Number(interpolant(inside)) - plane(inside)) <= allowed, method);
      });
      assert.ok(near(thinPlateAt(spline, inside), plane(inside), 100), "rbf");
    });
  });
});
