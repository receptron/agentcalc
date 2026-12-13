// INTERP2, which Excel and Google Sheets do not have. Checked against scipy's RegularGridInterpolator (the
// fixture written by tests/tools/generate_interp2_reference.py), the argument rules both ways, and generated
// grids against properties that need no reference: every method answers the grid's value at a grid point,
// linear reproduces a plane, cubic a bicubic polynomial, nearest one of the grid's values, and the answer
// does not change when x and y swap places with the grid transposed. Generated cases print their seed;
// rerun one with INTERP2_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, pick, type Random } from "./seededRandom.ts";
import { GRID_METHODS, gridError, gridValueAt, type Grid, type GridMethod } from "../../src/engine/functions/grid-interpolation-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const NA_ERROR = "#N/A";
const NUM_ERROR = "#NUM!";
const VALUE_ERROR = "#VALUE!";
const GENERATED_CASES = 200;
// Rounding allowed against a case's own scale, as a multiple of ε, in the generated properties.
const ROUNDING = 4096;
const FEWEST_POINTS = 4;
const MORE_POINTS = 4;
const GRID = "{0,1,2},{0,10},{1,2,3;4,5,6}";

interface ReferenceCase {
  formula: string;
  expected: (number | null)[];
  tolerance: number;
}

/** A fixture case: one expected value (null for scipy's out-of-bounds error) per (x, y) pair. */
function isReferenceCase(value: unknown): value is ReferenceCase {
  if (typeof value !== "object" || value === null) return false;
  const expected: unknown = Reflect.get(value, "expected");
  const typed = typeof Reflect.get(value, "formula") === "string" && typeof Reflect.get(value, "tolerance") === "number";
  return typed && Array.isArray(expected) && expected.every((cell) => cell === null || typeof cell === "number");
}

describe("against scipy.interpolate.RegularGridInterpolator", () => {
  it("answers every case of the fixture", () => {
    referenceCases("interp2-reference.json", isReferenceCase).forEach(({ formula, expected, tolerance }) => {
      const answer = spilledBeside(formula, [[0]]).flat();
      assert.equal(answer.length, expected.length, `${formula}: ${JSON.stringify(answer)}`);
      answer.forEach((cell, index) => {
        const wanted = expected[index] ?? null;
        if (wanted === null) return assert.equal(cell, NA_ERROR, `${formula} [${index}]`);
        const off = Math.abs(Number(cell) - wanted);
        assert.ok(typeof cell === "number" && off <= tolerance, `${formula} [${index}]: ${String(cell)} vs ${wanted}, off by ${off}, allowed ${tolerance}`);
      });
    });
  });
});

describe("the points", () => {
  it("answers one value for one point, and each pair of arrays of one shape in its place", () => {
    assert.equal(formulaValue(`=INTERP2(0.5,5,${GRID})`), 3);
    assert.deepEqual(spilledBeside(`=INTERP2({0.5;1},{5;10},${GRID})`, [[0]]), [[3], [5]]);
    assert.deepEqual(spilledBeside(`=INTERP2({0,2},5,${GRID})`, [[0]]), [[2.5, 4.5]]);
    assert.deepEqual(spilledBeside(`=INTERP2(1,{0,10},${GRID})`, [[0]]), [[2, 5]]);
  });

  it("keeps an error among the points in its place, and refuses arrays of different shapes", () => {
    assert.deepEqual(spilledBeside(`=INTERP2({0.5,"a"},{5,5},${GRID})`, [[0]]), [[3, VALUE_ERROR]]);
    assert.deepEqual(spilledBeside(`=INTERP2({0.5,3},{5,5},${GRID})`, [[0]]), [[3, NA_ERROR]]);
    assert.equal(formulaValue(`=INTERP2({0.5;1},{1,2},${GRID})`), NA_ERROR);
  });

  it("reads the method in any case, nearest taking the lower grid point halfway, and extrapolates when asked", () => {
    assert.deepEqual(spilledBeside(`=INTERP2({0.5,1.5},{5,5},${GRID},"Nearest")`, [[0]]), [[1, 2]]);
    assert.equal(formulaValue(`=INTERP2(3,5,${GRID})`), NA_ERROR);
    assert.equal(formulaValue(`=INTERP2(3,5,${GRID},,TRUE)`), 5.5);
    assert.equal(formulaValue(`=INTERP2(3,5,${GRID},"nearest",TRUE)`), 3);
  });
});

describe("the argument rules", () => {
  it("answers #N/A for values that are not a row per y and a column per x", () => {
    assert.equal(formulaValue("=INTERP2(0.5,5,{0,1},{0,10},{1,2,3;4,5,6})"), NA_ERROR);
    assert.equal(formulaValue("=INTERP2(0.5,5,{0,1,2},{0,10,20},{1,2,3;4,5,6})"), NA_ERROR);
  });

  it("answers #NUM! for an axis that does not rise strictly, and cubic with fewer than four points on an axis", () => {
    ["=INTERP2(0.5,5,{0,2,1},{0,10},{1,2,3;4,5,6})", "=INTERP2(0.5,5,{0,1,1},{0,10},{1,2,3;4,5,6})", `=INTERP2(0.5,5,${GRID},"cubic")`].forEach((formula) =>
      assert.equal(formulaValue(formula), NUM_ERROR, formula),
    );
  });

  it("answers #VALUE! for another method, a blank or text among the values, and an error cell as that error", () => {
    assert.equal(formulaValue(`=INTERP2(0.5,5,${GRID},"spline")`), VALUE_ERROR);
    assert.equal(formulaValue('=INTERP2(0.5,5,{0,1},{0,10},{1,2;"a",4})'), VALUE_ERROR);
    assert.deepEqual(
      spilledBeside("=INTERP2(0.5,5,A1:B1,C1:D1,A2:B3)", [
        [0, 1, 0, 10],
        [1, "", 0, 0],
        [3, 4, 0, 0],
      ]),
      [[VALUE_ERROR]],
    );
    assert.equal(formulaValue("=INTERP2(0.5,5,{0,1},{0,10},{1,2;3,4}/0)"), "#DIV/0!");
  });
});

const risingAxis = (random: Random, count: number): number[] =>
  Array.from({ length: count }).reduce<number[]>((axis) => [...axis, (axis.at(-1) ?? -5) + 0.25 + random() * 3], []);

/** A random grid of `FEWEST_POINTS` to `FEWEST_POINTS + MORE_POINTS` points on each axis, its values from `f`. */
function gridOf(random: Random, f: (x: number, y: number) => number): Grid {
  const xs = risingAxis(random, FEWEST_POINTS + Math.floor(random() * MORE_POINTS));
  const ys = risingAxis(random, FEWEST_POINTS + Math.floor(random() * MORE_POINTS));
  return { xs, ys, values: ys.map((y) => xs.map((x) => f(x, y))) };
}

const within = (random: Random, axis: readonly number[]): number => (axis[0] ?? 0) + random() * ((axis.at(-1) ?? 0) - (axis[0] ?? 0));

function interpolated(label: string, grid: Grid, x: number, y: number, method: GridMethod): number {
  assert.equal(gridError(grid, method), null, label);
  const value = gridValueAt(grid, x, y, method, false);
  assert.ok(!isSpreadsheetErrorValue(value), `${label}: ${String(value)}`);
  return value;
}

function checkGridPoints(random: Random, label: string): void {
  const grid = gridOf(random, () => Math.round((random() * 2 - 1) * 1000) / 10);
  const [i, j] = [Math.floor(random() * grid.ys.length), Math.floor(random() * grid.xs.length)];
  const [x, y, wanted] = [grid.xs[j] ?? 0, grid.ys[i] ?? 0, grid.values[i]?.[j] ?? 0];
  GRID_METHODS.forEach((method) => {
    const off = Math.abs(interpolated(label, grid, x, y, method) - wanted);
    assert.ok(off <= ROUNDING * Number.EPSILON * 1000, `${label} ${method}: grid point off by ${off}`);
  });
}

function checkPolynomials(random: Random, label: string): void {
  const [a, b, c, d] = [random(), random(), random(), random()].map((value) => value * 4 - 2);
  const plane = (x: number, y: number): number => (a ?? 0) + (b ?? 0) * x + (c ?? 0) * y;
  const bicubic = (x: number, y: number): number => plane(x, y) + (d ?? 0) * x ** 3 * y ** 3 + x * x * y;
  const flat = gridOf(random, plane);
  const curved = gridOf(random, bicubic);
  const [x, y] = [within(random, flat.xs), within(random, flat.ys)];
  const [u, v] = [within(random, curved.xs), within(random, curved.ys)];
  const scale = ROUNDING * Number.EPSILON * 1e4;
  assert.ok(Math.abs(interpolated(label, flat, x, y, "linear") - plane(x, y)) <= scale, `${label}: linear reproduces a plane`);
  assert.ok(Math.abs(interpolated(label, curved, u, v, "cubic") - bicubic(u, v)) <= scale * 1e3, `${label}: cubic reproduces a bicubic`);
}

function checkNearestAndSymmetry(random: Random, label: string): void {
  const grid = gridOf(random, () => Math.round(random() * 1000));
  const [x, y] = [within(random, grid.xs), within(random, grid.ys)];
  assert.ok(grid.values.flat().includes(interpolated(label, grid, x, y, "nearest")), `${label}: nearest is a grid value`);
  const transposed: Grid = { xs: grid.ys, ys: grid.xs, values: grid.xs.map((_, j) => grid.values.map((row) => row[j] ?? 0)) };
  const method = pick(
    random,
    GRID_METHODS.filter((name) => name !== "nearest"),
  );
  const [straight, swapped] = [interpolated(label, grid, x, y, method), interpolated(label, transposed, y, x, method)];
  assert.ok(Math.abs(straight - swapped) <= ROUNDING * Number.EPSILON * 1000, `${label} ${method}: transposing the grid changes nothing`);
}

const CHECKS = [checkGridPoints, checkPolynomials, checkNearestAndSymmetry];
const firstSeed = Number(process.env["INTERP2_SEED"] ?? Date.now() % 1_000_000);

describe(`generated grids (seed ${firstSeed}; rerun with INTERP2_SEED)`, () => {
  console.log(`interp2 seed ${firstSeed}`);
  CHECKS.forEach((check) => {
    it(`${check.name} holds for ${GENERATED_CASES} grids`, () => {
      Array.from({ length: GENERATED_CASES }, (_, offset) => firstSeed + offset).forEach((seed) => check(seededRandom(seed), `seed ${seed}`));
    });
  });
});
