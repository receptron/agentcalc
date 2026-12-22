// ODE.BVP, which Excel and Google Sheets do not have. Checked against scipy 1.18.1's solve_bvp
// (fixtures/ode-bvp-reference.json, from tests/tools/generate_ode_bvp_reference.py): the same collocation,
// Newton iteration and mesh refinement give the same spline, so every row agrees with scipy within a small share
// of the tolerance, and a problem scipy fails on fails here. Then closed forms, the sparse elimination, the
// argument rules both ways, and generated problems, which print their seed; rerun one with ODE_BVP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials } from "./seededRandom.ts";
import { MAX_BVP_EVALUATIONS, meshFits, solveBvp } from "../../src/engine/functions/bvp-math.ts";
import { sparseLu, sparseSolve } from "../../src/engine/functions/sparse-lu-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// The engine eliminates in another order than SuperLU, so Newton's iterates differ by rounding; rows must agree
// within this share of the case's tolerance.
const TOL_SHARE = 1e-2;

const baseSeed = Number(process.env["ODE_BVP_SEED"] ?? Date.now() % 1_000_000);

interface ReferenceCase {
  formula: string;
  rows: number[][] | null;
  tol: number;
}

const isRows = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number"));

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "tol") === "number" &&
  (Reflect.get(value, "rows") === null || isRows(Reflect.get(value, "rows")));

const cases = referenceCases("ode-bvp-reference.json", isReferenceCase);

const spilled = (formula: string): unknown[][] => spilledBeside(formula, [[""]]);

const close = (actual: unknown, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

describe("ODE.BVP agrees with scipy's solve_bvp", () => {
  cases.forEach(({ formula, rows, tol }) => {
    it(formula, () => {
      const answer = spilled(formula);
      if (rows === null) return assert.deepEqual(answer, [["#NUM!"]]);
      assert.equal(answer.length, rows.length, "a row per mesh point");
      answer.forEach((row, r) => assert.equal(row.length, rows[r]?.length, `row ${r}'s width`));
      rows.forEach((row, r) =>
        row.forEach((expected, c) =>
          assert.ok(close(answer[r]?.[c], expected, TOL_SHARE * tol), `row ${r} column ${c}: ${String(answer[r]?.[c])} vs ${expected}`),
        ),
      );
    });
  });
});

describe("closed forms", () => {
  it("y'' = -y with y(0) = 0 and y(1) = 1 is sin x / sin 1", () => {
    const rows = spilled(
      "=ODE.BVP(LAMBDA(x, y, HSTACK(INDEX(y, 2), -INDEX(y, 1))), LAMBDA(ya, yb, HSTACK(INDEX(ya, 1), INDEX(yb, 1) - 1)), SEQUENCE(11, 1, 0, 0.1), 0, 1E-8)",
    );
    rows.forEach(([x, y, slope]) => {
      assert.ok(typeof x === "number" && close(y, Math.sin(x) / Math.sin(1), 1e-8) && close(slope, Math.cos(x) / Math.sin(1), 1e-7), String(x));
    });
  });

  it("y' = x from y(0) = 0 is x²/2, read where f depends on x, a column per component", () => {
    const rows = spilled("=ODE.BVP(LAMBDA(x, y, x), LAMBDA(ya, yb, INDEX(ya, 1)), {0;0.5;1}, 1)");
    assert.equal(rows.length, 3);
    rows.forEach((row, j) => {
      assert.equal(row.length, 2);
      assert.ok(close(row[0], j / 2, 1e-15) && close(row[1], (j / 2) ** 2 / 2, 1e-12), String(row));
    });
  });

  it("a linear problem is solved however far the guess is", () => {
    const rows = spilled("=ODE.BVP(LAMBDA(x, y, HSTACK(INDEX(y, 2), 0)), LAMBDA(ya, yb, HSTACK(INDEX(ya, 1) - 2, INDEX(yb, 1) + 4)), {0;1;3}, {100, -50})");
    assert.deepEqual(
      rows.map(([x]) => x),
      [0, 1, 3],
    );
    rows.forEach(([x, y, slope]) => assert.ok(typeof x === "number" && close(y, 2 - 2 * x, 1e-10) && close(slope, -2, 1e-10), String(x)));
  });
});

describe("the sparse elimination", () => {
  it("solves a system that needs row exchanges, and finds an exactly singular one", () => {
    const rows = [
      new Map([[1, 2]]),
      new Map([
        [0, 3],
        [1, 1],
      ]),
    ];
    const lu = sparseLu(rows, () => rows.length);
    assert.ok(lu !== null);
    assert.deepEqual(sparseSolve(lu, [4, 5]), [1, 2]);
    assert.equal(
      sparseLu([new Map([[0, 1]]), new Map([[0, 2]])], () => 2),
      null,
    );
  });

  it("pivots on the larger of two nonzero entries, so a tiny one does not cancel the answer", () => {
    const lu = sparseLu(
      [
        new Map([
          [0, 1e-20],
          [1, 1],
        ]),
        new Map([
          [0, 1],
          [1, 1],
        ]),
      ],
      () => 2,
    );
    assert.ok(lu !== null);
    sparseSolve(lu, [2, 5]).forEach((value, c) => assert.ok(Math.abs(value - ([3, 2][c] ?? NaN)) < 1e-12, String(value)));
  });

  it("agrees with the answer it was built from over generated banded systems", () => {
    forTrials(baseSeed, 40, (random) => {
      const size = 2 + Math.floor(random() * 8);
      const rows = Array.from(
        { length: size },
        (_, r) => new Map([r - 1, r, r + 1, size - 1].filter((c) => c >= 0 && c < size).map((c) => [c, random() + (c === r ? size : 0)])),
      );
      const solution = rows.map(() => random() - 0.5);
      const rhs = rows.map((row) => [...row].reduce((sum, [c, value]) => sum + value * (solution[c] ?? 0), 0));
      const lu = sparseLu(rows, () => size);
      assert.ok(lu !== null);
      sparseSolve(lu, rhs).forEach((value, c) => assert.ok(Math.abs(value - (solution[c] ?? 0)) < 1e-10, `${size}`));
    });
  });
});

describe("ODE.BVP's arguments", () => {
  const swap = "LAMBDA(x, y, HSTACK(INDEX(y, 2), -INDEX(y, 1)))";
  const ends = "LAMBDA(ya, yb, HSTACK(INDEX(ya, 1), INDEX(yb, 1) - 1))";

  it("takes a guess as one number, a row of components or a row per mesh point, alike", () => {
    const one = spilled(`=ODE.BVP(${swap}, ${ends}, {0;0.5;1}, 0)`);
    assert.deepEqual(spilled(`=ODE.BVP(${swap}, ${ends}, {0;0.5;1}, {0, 0})`), one);
    assert.deepEqual(spilled(`=ODE.BVP(${swap}, ${ends}, {0;0.5;1}, {0,0;0,0;0,0})`), one);
    assert.equal(one.length, 3);
  });

  it("gives a single-number guess to every component, not only the first", () => {
    const reversed = "=ODE.BVP(LAMBDA(x, y, HSTACK(-EXP(INDEX(y, 2)), INDEX(y, 1))), LAMBDA(ya, yb, HSTACK(INDEX(ya, 2), INDEX(yb, 2))), {0;0.25;0.5;0.75;1}";
    assert.ok(Number(spilled(`${reversed}, 3)`)[2]?.[2]) > 4, "the upper branch");
    assert.ok(Number(spilled(`${reversed}, {3, 0})`)[2]?.[2]) < 1, "the lower branch");
    assert.ok(Number(spilled(`${reversed}, {0, 3})`)[2]?.[2]) > 4, "a row's second value reaches the second component");
  });

  it("takes the smallest width that fits, and #VALUE! when the widths fail with different errors", () => {
    assert.deepEqual(spilled("=ODE.BVP(LAMBDA(x, y, y), LAMBDA(ya, yb, ya), {0;1}, 0)"), [
      [0, 0],
      [1, 0],
    ]);
    assert.equal(formulaValue("=ODE.BVP(LAMBDA(x, y, IF(COLUMNS(y) = 1, NA(), 1/0)), LAMBDA(ya, yb, ya), {0;1}, 0)"), "#VALUE!");
  });

  it("raises a tolerance of 0 to 100ε rather than refusing it or taking the default", () => {
    const [, end] = spilled("=ODE.BVP(LAMBDA(x, y, 1E-8*x^4), LAMBDA(ya, yb, INDEX(ya, 1)), {0;1}, 0, 0)");
    assert.ok(Math.abs(Number(end?.[1]) - 2e-9) < 1e-14, String(end));
  });

  it("answers #VALUE! for LAMBDAs of another arity or answer, a guess of another shape, and non-numbers", () => {
    [
      `=ODE.BVP(LAMBDA(y, y), ${ends}, {0;1}, 0)`,
      `=ODE.BVP(${swap}, LAMBDA(ya, ya), {0;1}, 0)`,
      `=ODE.BVP(${swap}, LAMBDA(ya, yb, INDEX(ya, 1)), {0;1}, 0)`,
      `=ODE.BVP(${swap}, ${ends}, {0;0.5;1}, {0,0;0,0})`,
      `=ODE.BVP(${swap}, ${ends}, {0;1}, {0, 0, 0})`,
      `=ODE.BVP(LAMBDA(x, y, "a"), ${ends}, {0;1}, 0)`,
      `=ODE.BVP(${swap}, ${ends}, {0;"a"}, 0)`,
      `=ODE.BVP(${swap}, ${ends}, {0;1}, "a")`,
    ].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
  });

  it("answers #NUM! for a mesh not strictly increasing, a negative tolerance, a singular system and boundary conditions no solution meets; the LAMBDAs' errors as themselves", () => {
    [
      `=ODE.BVP(${swap}, ${ends}, {0;0;1}, 0)`,
      `=ODE.BVP(${swap}, ${ends}, {1;0}, 0)`,
      `=ODE.BVP(${swap}, ${ends}, 0, 0)`,
      `=ODE.BVP(${swap}, ${ends}, {0;1}, 0, -1)`,
      `=ODE.BVP(${swap}, LAMBDA(ya, yb, HSTACK(INDEX(ya, 1), INDEX(ya, 1))), {0;1}, 0)`,
      "=ODE.BVP(LAMBDA(x, y, 0*y), LAMBDA(ya, yb, ya^2 + 1), {0;1}, 1)",
    ].forEach((formula) => assert.equal(formulaValue(formula), "#NUM!", formula));
    assert.equal(formulaValue(`=ODE.BVP(${swap}, LAMBDA(ya, yb, NA()), {0;1}, 0)`), "#N/A");
    assert.equal(formulaValue(`=ODE.BVP(LAMBDA(x, y, 1/x), ${ends}, {0;1}, 0)`), "#DIV/0!");
    assert.equal(formulaValue(`=ODE.BVP(LAMBDA(x, y, 1/x), ${ends}, {0;1}, {0;0})`), "#DIV/0!");
    assert.equal(formulaValue(`=ODE.BVP(LAMBDA(x, y, NA()), ${ends}, {0;1}, 0)`), "#N/A");
    assert.equal(formulaValue(`=ODE.BVP(${swap}, LAMBDA(ya, ya), {0;1}, 0, -1)`), "#VALUE!");
    assert.equal(formulaValue(`=ODE.BVP(LAMBDA(x, y, HSTACK(INDEX(y, 2), 1/(x-0.5))), ${ends}, {0;1}, 0)`), "#DIV/0!");
  });

  it("meshFits wants two points or more, strictly increasing", () => {
    assert.ok(meshFits([0, 1]) && meshFits([-1, 0, 2]));
    assert.ok(!meshFits([]) && !meshFits([0]) && !meshFits([0, 0]) && !meshFits([1, 0]) && !meshFits([0, NaN]));
  });
});

describe(`generated problems (seed ${baseSeed}; rerun with ODE_BVP_SEED=${baseSeed})`, () => {
  it("y'' = k²·y between two values meets the closed form in sinh", () => {
    forTrials(baseSeed + 1, 12, (random) => {
      const [k, left, right, length] = [0.5 + 2 * random(), 4 * random() - 2, 4 * random() - 2, 0.5 + 2 * random()];
      const mesh = Array.from({ length: 6 }, (_, j) => (length * j) / 5);
      const rows = solveBvp(
        (_x, y) => [y[1] ?? 0, k * k * (y[0] ?? 0)],
        (ya, yb) => [(ya[0] ?? 0) - left, (yb[0] ?? 0) - right],
        mesh,
        mesh.map(() => [0, 0]),
        1e-8,
      );
      assert.ok(!isSpreadsheetErrorValue(rows), `${k} ${left} ${right} ${length}`);
      const exact = (x: number): number => (left * Math.sinh(k * (length - x)) + right * Math.sinh(k * x)) / Math.sinh(k * length);
      rows.forEach((row, j) => assert.ok(Math.abs((row[0] ?? NaN) - exact(mesh[j] ?? 0)) < 1e-6 * (1 + Math.abs(left) + Math.abs(right)), `${k} ${j}`));
    });
  });

  it("stops with #NUM! once the calls pass the budget, having called the functions exactly that often", () => {
    forTrials(baseSeed + 2, 10, (random) => {
      const budget = 1 + Math.floor(random() * 200);
      const state = { calls: 0, metered: 0 };
      const answer = solveBvp(
        (_x, y) => ((state.calls += 1), [y[1] ?? 0, 400 * (y[0] ?? 0)]),
        (ya, yb) => ((state.calls += 1), [(ya[0] ?? 0) - 1, yb[0] ?? 0]),
        [0, 1],
        [
          [0, 0],
          [0, 0],
        ],
        1e-12,
        { meter: (calls) => void (state.metered += calls), budget },
      );
      assert.equal(answer, NUM_ERROR);
      assert.deepEqual([state.calls, state.metered], [budget, budget + 1]);
    });
    assert.ok(MAX_BVP_EVALUATIONS > 0);
  });
});
