// leastSquaresSolution and the QR reduction it rests on. Generated cases print their seed; rerun one with
// LEAST_SQUARES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, type Random } from "./seededRandom.ts";
import { qrReduction } from "../../src/engine/functions/factorization-math.ts";
import { leastSquaresSolution } from "../../src/engine/functions/least-squares-solve-math.ts";
import { minimumNormSolution } from "../../src/engine/functions/pseudo-inverse-math.ts";
import { singularValueDecomposition } from "../../src/engine/functions/svd-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const SEED = Number(process.env["LEAST_SQUARES_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// Relative to the problem's scale: rounding in a factorization of these small, well-conditioned systems.
const CLOSE = 1e-9;
// Far above the linear solve's time on a loaded machine, far below the cubic one it replaced.
const LINEAR_TIME_BUDGET_MS = 10_000;

const solved = (a: number[][], y: number[]): number[] => {
  const x = leastSquaresSolution(a, y);
  assert.ok(Array.isArray(x), `seed ${SEED} solved`);
  return x;
};

const residual = (a: number[][], y: number[], x: number[]): number[] =>
  y.map((value, row) => value - (a[row] ?? []).reduce((sum, entry, column) => sum + entry * (x[column] ?? 0), 0));

const norm = (values: number[]): number => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));

// The smallest singular value a share of the largest past which x is unique and well determined: proportional columns,
// not only copies, fall below it.
const WELL_DETERMINED = 1e-8;

/** Whether A has full column rank with room to spare, judged by its singular values. */
function wellDetermined(a: number[][]): boolean {
  const svd = singularValueDecomposition(a);
  if (isSpreadsheetErrorValue(svd) || a.length < (a[0]?.length ?? 0)) return false;
  const largest = Math.max(0, ...svd.values);
  return largest > 0 && svd.values.every((value) => value > WELL_DETERMINED * largest);
}

const near = (actual: number, expected: number, scale: number): boolean => Math.abs(actual - expected) <= CLOSE * Math.max(1, scale);

/** An m×k matrix of small numbers, and with `repeated` its last column a copy of the first (rank deficient). */
function generated(random: Random, rows: number, columns: number, repeated: boolean): { a: number[][]; y: number[] } {
  const value = (): number => Math.round((random() * 20 - 10) * 10) / 10;
  const a = Array.from({ length: rows }, () => Array.from({ length: columns }, value));
  if (repeated && columns > 1) a.forEach((row) => (row[columns - 1] = row[0] ?? 0));
  return { a, y: Array.from({ length: rows }, value) };
}

const shape = (random: Random): [number, number] => [1 + Math.floor(random() * 8), 1 + Math.floor(random() * 5)];

describe(`leastSquaresSolution over generated systems (seed ${SEED})`, () => {
  it("meets the normal equations, Aᵀ·(y − A·x) = 0", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [rows, columns] = shape(random);
      const { a, y } = generated(random, rows, columns, random() < 0.3);
      const r = residual(a, y, solved(a, y));
      const scale = norm(y) * Math.max(1, ...a.flat().map(Math.abs));
      Array.from({ length: columns }, (_, column) => a.reduce((sum, row, at) => sum + (row[column] ?? 0) * (r[at] ?? 0), 0)).forEach((g) =>
        assert.ok(Math.abs(g) <= CLOSE * Math.max(1, scale), `seed ${SEED} gradient ${g}`),
      );
    }));

  it("agrees with the SVD's minimum-norm solution", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [rows, columns] = shape(random);
      const { a, y } = generated(random, rows, columns, random() < 0.3);
      const reference = minimumNormSolution(a, y, Math.max(rows, columns) * Number.EPSILON);
      assert.ok(Array.isArray(reference));
      const x = solved(a, y);
      const scale = norm(reference);
      // Where A has full column rank both are the unique minimiser; otherwise only the residual must agree.
      assert.ok(near(norm(residual(a, y, x)), norm(residual(a, y, reference)), norm(y)), `seed ${SEED} residual`);
      if (wellDetermined(a)) {
        x.forEach((value, at) => assert.ok(near(value, reference[at] ?? 0, scale), `seed ${SEED} x${at}`));
      }
    }));

  it("answers the same x in any column scale, as the shifts are exact", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [rows, columns] = shape(random);
      const { a, y } = generated(random, Math.max(rows, columns), columns, false);
      const shifts = Array.from({ length: columns }, () => Math.floor(random() * 1200) - 600);
      const shifted = a.map((row) => row.map((value, column) => value * 2 ** (shifts[column] ?? 0)));
      const x = solved(a, y);
      solved(shifted, y).forEach((value, at) => assert.equal(value * 2 ** (shifts[at] ?? 0), x[at], `seed ${SEED} x${at}`));
    }));
});

describe("leastSquaresSolution's column shifts", () => {
  it("answers the same x for a column whose largest entry lies just below a power of two, in any scale", () => {
    const x = leastSquaresSolution(
      [
        [0.9999999999999999, 1],
        [0, 0],
      ],
      [1, 0],
    );
    const scaled = leastSquaresSolution(
      [
        [7.999999999999999, 1],
        [0, 0],
      ],
      [1, 0],
    );
    assert.ok(Array.isArray(x) && Array.isArray(scaled));
    assert.deepEqual(scaled, [(x[0] ?? 0) / 8, x[1]]);
  });
});

describe("leastSquaresSolution's refinement", () => {
  it("recovers many small terms that a reflector's floating-point projection loses beside two large ones", () => {
    // Aᵀ·A = 3 and Aᵀ·y = 65536 exactly; Qᵀ·y summed in floating point drops every 1/256 · 256.
    const middle = 65_536;
    const a = [[1], ...Array.from({ length: middle }, () => [1 / 256]), [1]];
    const y = [2 ** 52, ...Array.from({ length: middle }, () => 256), -(2 ** 52)];
    const x = leastSquaresSolution(a, y);
    assert.ok(Array.isArray(x) && Math.abs((x[0] ?? 0) - 65_536 / 3) < 1e-6, JSON.stringify(x));
  });

  it("recovers them as well when a zero column makes A rank deficient", () => {
    const middle = 65_536;
    const a = [[1, 0], ...Array.from({ length: middle }, () => [1 / 256, 0]), [1, 0]];
    const y = [1, ...Array.from({ length: middle }, () => 2 ** -44), -1];
    const x = leastSquaresSolution(a, y);
    const optimum = 2 ** -36 / 3;
    const relativeTolerance = 1e-12;
    assert.ok(Array.isArray(x) && Math.abs((x[0] ?? 0) - optimum) < relativeTolerance * optimum && x[1] === 0, JSON.stringify(x));
  });
});

describe("leastSquaresSolution's edges", () => {
  it("answers no x for no columns, and 0 for a zero A or a zero y", () => {
    assert.deepEqual(leastSquaresSolution([[]], [1]), []);
    assert.deepEqual(
      leastSquaresSolution(
        [
          [0, 0],
          [0, 0],
        ],
        [1, 2],
      ),
      [0, 0],
    );
    assert.deepEqual(
      leastSquaresSolution(
        [
          [1, 2],
          [3, 4],
        ],
        [0, 0],
      ),
      [0, 0],
    );
  });

  it("solves systems whose entries sit at the ends of the number range", () => {
    const [large] = solved([[2], [2]], [1.4e308, 1.4e308]);
    assert.ok(near(large ?? 0, 7e307, 7e307), String(large));
    const [small] = solved([[1e-300], [1e-300]], [1e-300, 1e-300]);
    assert.ok(near(small ?? 0, 1, 1), String(small));
  });
});

describe("leastSquaresSolution's rank cut-off", () => {
  it("keeps a coupling the SVD's rotations would round away", () => {
    assert.deepEqual(
      leastSquaresSolution(
        [
          [1, 0],
          [-1e-16, 1],
        ],
        [1e16, 0],
      ),
      [1e16, 1],
    );
  });

  it("drops a direction below max(m, n)·ε of the largest, as numpy lstsq does", () => {
    // Twenty rows put the cut-off above 1e-15; R's second diagonal entry lands between the two.
    const rows = 20;
    const nearlyEqual = 80 * Number.EPSILON;
    const a = Array.from({ length: rows }, (_, row) => [1, row === 0 ? 1 + nearlyEqual : 1]);
    const y = Array.from({ length: rows }, (_, row) => (row === 0 ? 1 : 0));
    const reference = minimumNormSolution(a, y, rows * Number.EPSILON);
    assert.ok(Array.isArray(reference));
    solved(a, y).forEach((value, column) => assert.ok(near(value, reference[column] ?? Number.NaN, 1), `x${column} ${value}`));
  });

  it("answers the minimum-norm x of a wide system in the shifted columns' units", () => {
    const [x1, x2] = solved([[1, 1]], [1]);
    assert.ok(near(x1 ?? 0, 0.5, 1) && near(x2 ?? 0, 0.5, 1), `${String(x1)} ${String(x2)}`);
    // The second column is halved, so the norm minimised is that of (x1, 2·x2): x = (0.5, 0.25), not (0.2, 0.4).
    const [y1, y2] = solved([[1, 2]], [1]);
    assert.ok(near(y1 ?? 0, 0.5, 1) && near(y2 ?? 0, 0.25, 1), `${String(y1)} ${String(y2)}`);
  });
});

describe("leastSquaresSolution's rank test and refinement", () => {
  it("judges rank by R's singular values, not its diagonal, for exactly dependent columns", () => {
    // 5·a₁ + a₂ + a₃ = 0. R's last diagonal entry is rounding, yet above the cut-off times the largest.
    const a = [
      [-5, 28, -3],
      [-2, 13, -3],
      [-3, 13, 2],
    ];
    const y = [1, 2, 3];
    const x = solved(a, y);
    const reference = minimumNormSolution(a, y, a.length * Number.EPSILON);
    assert.ok(Array.isArray(reference));
    assert.ok(near(norm(residual(a, y, x)), norm(residual(a, y, reference)), norm(y)), `residual ${norm(residual(a, y, x))}`);
    assert.ok(norm(x) < 1 / Math.sqrt(Number.EPSILON), `x ${JSON.stringify(x)}`);
  });

  it("refines away what the reflectors or the shift of y lost", () => {
    assert.deepEqual(
      solved(
        [
          [0, 1],
          [1, 0],
        ],
        [1e20, 1],
      ),
      [1, 1e20],
    );
    assert.deepEqual(
      solved(
        [
          [1e200, 0],
          [0, 1e-200],
        ],
        [1e200, 1e-200],
      ),
      [1, 1],
    );
  });
});

/** Mᵀ·N for matrices of the same rows. */
const crossProduct = (m: number[][], n: number[][]): number[][] =>
  (m[0] ?? []).map((_, i) => (n[0] ?? []).map((__, j) => m.reduce((sum, row, at) => sum + (row[i] ?? 0) * (n[at]?.[j] ?? 0), 0)));

describe("qrReduction", () => {
  it("gives an upper-triangular R and Qᵀ·y of A's rows reordered, without forming Q: RᵀR = AᵀA and Rᵀ·Qᵀy = Aᵀy", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [rows, columns] = shape(random);
      const { a, y } = generated(random, rows, columns, random() < 0.3);
      const { r, qty } = qrReduction(a, y);
      r.forEach((row, i) => row.slice(0, i).forEach((value) => assert.equal(value, 0, `seed ${SEED} R`)));
      const scale = norm(a.flat()) ** 2 + norm(y) ** 2;
      const gram = crossProduct(a, a);
      crossProduct(r, r).forEach((row, i) => row.forEach((value, j) => assert.ok(near(value, gram[i]?.[j] ?? 0, scale), `seed ${SEED} RᵀR`)));
      const aty = crossProduct(
        a,
        y.map((value) => [value]),
      ).map(([value]) => value ?? 0);
      const rtqty = crossProduct(
        r,
        qty.map((value) => [value]),
      ).map(([value]) => value ?? 0);
      rtqty.forEach((value, at) => assert.ok(near(value, aty[at] ?? 0, scale), `seed ${SEED} Aᵀy`));
      assert.ok(norm(qty) <= norm(y) * (1 + 1e-12), `seed ${SEED} |Qᵀy|`);
    }));

  it("solves a wide rank-deficient system in time linear in its width", () => {
    // The SVD of the whole of A once completed an n × n basis: cubic in the columns.
    const width = 3_000;
    const started_ms = performance.now();
    const x = leastSquaresSolution(
      [0, 1].map(() => Array.from({ length: width }, () => 1)),
      [1, 1],
    );
    assert.ok(Array.isArray(x) && x.every((value) => Math.abs(value - 1 / width) < 1e-15), "minimum norm");
    // A timeout cannot fire while the solve holds the event loop, so the time is asserted after it returns.
    assert.ok(performance.now() - started_ms < LINEAR_TIME_BUDGET_MS);
  });

  it("leads each reflector with the column's largest entry, so a small target entry beside a large one is kept", () => {
    const x = leastSquaresSolution(
      [
        [0, 1],
        [1, 0],
        [0, 1],
      ],
      [1e20, 1, 0],
    );
    assert.ok(Array.isArray(x) && x[0] === 1, JSON.stringify(x));
  });
});
