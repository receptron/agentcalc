// The BFGS update in shifted terms: the same double as the plain formulas wherever those stay finite, and the
// exact update where a plain dot product would overflow.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bfgsUpdated, type InverseHessian } from "../../src/engine/functions/bfgs-update-math.ts";
import { dot } from "../../src/engine/functions/linear-algebra-math.ts";
import { forTrials } from "./seededRandom.ts";

/** The update written as L-BFGS-B states it: skip unless s·y > ε|g·s|, first matrix (s·y / y·y)·I, product form. */
function plainUpdate(state: InverseHessian, s: number[], y: number[], g: number[]): InverseHessian {
  const sy = dot(s, y);
  if (!(sy > Number.EPSILON * Math.abs(dot(g, s)))) return state;
  const scale = sy / dot(y, y);
  const h = state.learned ? state.inverse : state.inverse.map((row) => row.map((value) => value * scale));
  const v = s.map((_value, i) => s.map((sj, j) => (i === j ? 1 : 0) - ((y[i] ?? 0) / sy) * sj));
  const hv = h.map((row) => s.map((_value, j) => row.reduce((sum, value, k) => sum + value * (v[k]?.[j] ?? 0), 0)));
  const inverse = s.map((si, i) => s.map((sj, j) => hv.reduce((sum, row, k) => sum + (v[k]?.[i] ?? 0) * (row[j] ?? 0), 0) + (si / sy) * sj));
  return { inverse, learned: true };
}

const baseSeed = Number(process.env["BFGS_UPDATE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2000;
const MAX_SIZE = 4;
const HALF = 0.5;
// Entries of magnitude 1E-150 to 1E150 mixed within a vector, a tenth of them 0: products reach across the doubles,
// so terms far apart in size meet, while s·y, y·y and g·s stay finite.
const DECADES = 300;
const ZERO_SHARE = 0.1;

describe(`generated updates (seed ${baseSeed}; rerun with BFGS_UPDATE_SEED=${baseSeed})`, () => {
  it("are the plain formulas' doubles, skip and all, where those stay finite", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const size = 1 + Math.floor(random() * MAX_SIZE);
      const entry = (): number => (random() < ZERO_SHARE ? 0 : (random() < HALF ? -1 : 1) * 10 ** ((random() - HALF) * DECADES));
      const vector = (): number[] => Array.from({ length: size }, entry);
      const m = Array.from({ length: size }, vector);
      const inverse = m.map((row) => row.map((_value, j) => dot(row, m[j] ?? [])));
      const state = { inverse, learned: random() < HALF };
      const [s, y, g] = [vector(), vector(), vector()];
      assert.deepEqual(bfgsUpdated(state, s, y, g), plainUpdate(state, s, y, g), `seed ${baseSeed}`);
    });
  });
});

// s·y = 2¹⁰²⁴ overflows, where the exact update is s² / s·y = 2⁻¹⁰²²; the plain formulas leave 1.
const OVERFLOWING_SLOPE = 2 ** 1023;
const SMALLEST_NORMAL = 2 ** -1022;

// g·s = −2⁻¹⁰⁰ against s·y = 2⁻¹⁶⁰: skipped, though g's other entry 2¹⁰²³ would shift the deciding one to 0.
const SKIPPED = { s: [1, 0, 1], y: [0, 0, 2 ** -160], g: [-(2 ** -100), 2 ** 1023, 0] };
// H₂₂ = 2⁻⁶⁰⁰ plus s₂² / s·y = 2⁻⁶⁰⁰ · 2: the second term would underflow as a product of shifted entries.
const MIXED = {
  inverse: [
    [2 ** 600, 0],
    [0, 2 ** -600],
  ],
  s: [2 ** 600, 1],
  y: [1, 0],
  g: [-1, 0],
  corner: 3 * 2 ** -600,
};

describe("the BFGS update with entries far apart in size", () => {
  it("skips by the term that decides it, whatever the gradient's other entries", () => {
    const state = {
      inverse: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      learned: false,
    };
    assert.deepEqual(bfgsUpdated(state, SKIPPED.s, SKIPPED.y, SKIPPED.g), state);
  });

  it("keeps a small term beside a large one", () => {
    const { inverse } = bfgsUpdated({ inverse: MIXED.inverse, learned: true }, MIXED.s, MIXED.y, MIXED.g);
    assert.equal(inverse[1]?.[1], MIXED.corner);
  });
});

describe("the BFGS update where a plain dot product overflows", () => {
  it("keeps the update where s·y itself overflows", () => {
    const { inverse } = bfgsUpdated({ inverse: [[1]], learned: true }, [2], [OVERFLOWING_SLOPE], [-1]);
    assert.equal(inverse[0]?.[0], SMALLEST_NORMAL);
  });

  it("skips an update whose step or gradient change is no finite number", () => {
    const state = { inverse: [[1]], learned: true };
    assert.equal(bfgsUpdated(state, [1], [Infinity], [-1]).inverse, state.inverse);
    assert.equal(bfgsUpdated(state, [Number.NaN], [1], [-1]).inverse, state.inverse);
  });
});
