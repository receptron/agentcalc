/**
 * The QUADPROG KKT checker's search for multipliers: it tries more than one set of weights, so a gradient that is 0
 * up to its rounding is not refused for a weight the fit gave it, and a point off its optimum is still rejected.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { solveQuadraticProgram, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { checkStationary } from "./quadraticProgramChecks.ts";

describe("the KKT check tries more than one set of weights", () => {
  it("take no weight fitted to a gradient that is 0 up to its rounding, and still reject a point off the optimum", () => {
    // QUADPROG_SEED=103238, trial 8: x₂ is the double next to 2/25, so −(Q·x + c) is [0, 2⁻⁵²], its rounding.
    const rounded: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 25],
      ],
      c: [0, -2],
      inequalities: {
        coefficients: [
          [4, 2],
          [-5, -2],
          [-1, -3],
          [2, 4],
        ],
        rhs: [-9, 14, 7, -5],
      },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: -3, upper: 0 },
        { lower: -1, upper: 1 },
      ],
    };
    const answer = solveQuadraticProgram(rounded);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkStationary(rounded, answer.x, "QUADPROG's answer");
    checkStationary(rounded, [-2.66, 0.08], "x = [−2.66, 0.08], held by the row 2·x₁ + 4·x₂ ≤ −5");
    assert.throws(() => checkStationary(rounded, [-2.7, 0.07], "x₂ = 0.07, the gradient −0.25 along x₂"));
  });

  it("pass an x at the rounding of 0 solved through a row with a larger one, and reject one that is off", () => {
    // x₁ is 0 solved through the row −4·x₁ − 3·x₂ ≤ −9 at x₂ = 3, so it carries a few ε of 3, and so does 25·x₁.
    const throughRow: QuadraticProgramSpec = {
      q: [
        [25, 0],
        [0, 25],
      ],
      c: [0, -3],
      inequalities: {
        coefficients: [
          [-4, -3],
          [-4, -1],
        ],
        rhs: [-9, -1],
      },
      equalities: { coefficients: [[0, -5]], rhs: [-15] },
      bounds: [
        { lower: -2, upper: 2 },
        { lower: 1, upper: 4 },
      ],
    };
    checkStationary(throughRow, [2.275957200481571e-16, 3], "x₁ the rounding of 0");
    assert.throws(() => checkStationary(throughRow, [1e-6, 3], "x₁ = 1e-6, the row slack and the gradient −2.5e-5"));
  });
});

describe("the KKT check certifies a point only with weights that meet every entry", () => {
  it("keep a multiplier as small as the gradient entry it meets", () => {
    const tinyCost: QuadraticProgramSpec = {
      q: [
        [1, 0],
        [0, 0],
      ],
      c: [-1, 1e-15],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: 0, upper: 2 },
        { lower: 0, upper: 2 },
      ],
    };
    checkStationary(tinyCost, [1, 0], "x = [1, 0], x₂'s lower bound weighed 1e-15");
    assert.throws(() => checkStationary(tinyCost, [1, 1], "x₂ = 1, off its bound with the gradient −1e-15"));
  });

  it("reject a descent along Q's null space beside large entries", () => {
    const large = 1e14;
    const nullDescent: QuadraticProgramSpec = {
      q: [
        [large, large, 0],
        [large, large, 0],
        [0, 0, 0],
      ],
      c: [-1, 1, 0],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [[1, 1, 1]], rhs: [1] },
      bounds: [
        { lower: -2, upper: 2 },
        { lower: -2, upper: 2 },
        { lower: -2, upper: 2 },
      ],
    };
    checkStationary(nullDescent, [2, -2, 1], "x = [2, −2, 1], objective −4");
    assert.throws(() => checkStationary(nullDescent, [0, 0, 1], "x = [0, 0, 1], objective 0, descent along [1, −1, 0]"));
  });

  it("reject a point whose gradient is off by a huge amount beside a huge entry", () => {
    const huge: QuadraticProgramSpec = {
      q: [
        [1e300, 1e-10],
        [1e-10, 1e-10],
      ],
      c: [0, -1],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: 0, upper: 2e10 },
        { lower: 0, upper: 2e10 },
      ],
    };
    checkStationary(huge, [0, 1e10], "x = [0, 1e10]");
    assert.throws(() => checkStationary(huge, [1, 1e10], "x₁ = 1, objective about 5e299"));
  });
});

describe("the KKT check keeps the fitted weights among those it tries", () => {
  it("pass a point the fitted weights meet exactly", () => {
    const exactAtNormals: QuadraticProgramSpec = {
      q: [
        [1, 0, 4],
        [0, 0, 0],
        [4, 0, 17],
      ],
      c: [5, 0, 4],
      inequalities: {
        coefficients: [
          [3, -4, 4],
          [-5, 5, -1],
          [2, -5, 4],
          [3, 5, -2],
        ],
        rhs: [5, -16, 4, 10],
      },
      equalities: { coefficients: [[2, -1, 4]], rhs: [-1] },
      bounds: [
        { lower: 3, upper: 5 },
        { lower: -1, upper: 0 },
        { lower: -3, upper: -2 },
      ],
    };
    checkStationary(exactAtNormals, [3.0000000000000004, -0.9999999999999991, -2], "QUADPROG's answer, x₃ on its upper bound");
  });
});

describe("the KKT check tries the fitted weights before zeroing any", () => {
  it("pass an answer whose fixed variable's two bounds share an entry, where zeroing drops a weight it needs", () => {
    const fixedLast: QuadraticProgramSpec = {
      q: [
        [13, -8, 6, -10],
        [-8, 20, -8, -10],
        [6, -8, 4, 0],
        [-10, -10, 0, 25],
      ],
      c: [4, -5, 2, 0],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [[3, -1, 4, 0]], rhs: [16] },
      bounds: [
        { lower: -1, upper: 3 },
        { lower: -2, upper: 0 },
        { lower: 1, upper: 4 },
        { lower: 0, upper: 0 },
      ],
    };
    checkStationary(fixedLast, [6.661338147750939e-16, 0, 4, 0], "QUADPROG's answer, x₁ at the rounding of 0");
    assert.throws(() => checkStationary(fixedLast, [0.4 / 3, 0, 3.9, 0], "x₃ = 3.9, off its upper bound where the gradient pushes it"));
  });
});

describe("the KKT check tries the fitted weights with more than one rule for 0", () => {
  it("pass a bound multiplier as small as its entry beside a larger one", () => {
    const box = { lower: 0, upper: 2 };
    const tinyBound: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 0],
      ],
      c: [1, 1e-15],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [box, box],
    };
    checkStationary(tinyBound, [0, 0], "x = [0, 0], both lower bounds weighed");
    assert.throws(() => checkStationary(tinyBound, [0, 1], "x₂ = 1, off its bound with the gradient −1e-15"));
  });

  it("pass the seed's program with a steeper curvature, where the fit weighs the held row", () => {
    const steeper: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 147],
      ],
      c: [0, -13],
      inequalities: {
        coefficients: [
          [4, 2],
          [-5, -2],
          [-1, -3],
          [2, 4],
        ],
        rhs: [-9, 14, 7, -5],
      },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: -3, upper: 0 },
        { lower: -1, upper: 1 },
      ],
    };
    checkStationary(steeper, [-2.6768707482993195, 0.0884353741496598], "QUADPROG's answer, x₂ within an ulp of 13/147");
    assert.throws(() => checkStationary(steeper, [-2.7, 0.07], "x₂ = 0.07, off the optimum"));
  });
});

describe("the KKT check rejects a descent beside steep coefficients", () => {
  const steep = 2 ** 48;
  const box = { lower: 0, upper: 2 };
  const none = { coefficients: [], rhs: [] };
  const steepProgram = (q: number[][], inequalities: QuadraticProgramSpec["inequalities"], first = box): QuadraticProgramSpec => ({
    q,
    c: [0, 0],
    inequalities,
    equalities: none,
    bounds: [first, box],
  });

  it("reject one along x₂ with x₁ on its bound", () => {
    const pulling = steepProgram(
      [
        [steep * steep, steep],
        [steep, 1],
      ],
      none,
    );
    checkStationary(pulling, [0, 0], "x = [0, 0], objective 0");
    assert.throws(() => checkStationary(pulling, [0, 1], "x = [0, 1], objective 0.5, x₁ held at its lower bound"));
    const pushing = steepProgram(
      [
        [steep * steep, -steep],
        [-steep, 2],
      ],
      none,
    );
    checkStationary(pushing, [0, 0], "x = [0, 0], objective 0");
    assert.throws(() => checkStationary(pushing, [0, 1], "x = [0, 1], objective 1"));
  });

  it("reject one along x₂ with x₁ on a held row", () => {
    const rowHeld = steepProgram(
      [
        [steep * steep, steep],
        [steep, 1],
      ],
      { coefficients: [[-1, 0]], rhs: [0] },
      { lower: -2, upper: 2 },
    );
    checkStationary(rowHeld, [0, 0], "x = [0, 0], objective 0");
    assert.throws(() => checkStationary(rowHeld, [0, 1], "x = [0, 1], objective 0.5, the row −x₁ ≤ 0 held"));
  });
});

describe("the KKT check gives an x linked to a larger one no allowance", () => {
  it("reject a point a chain of equalities links to its optimum", () => {
    const link = 2 ** 24;
    const wide = { lower: -2, upper: 2 };
    const chained: QuadraticProgramSpec = {
      q: [
        [link ** 4, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      c: [0, 0, 0],
      inequalities: { coefficients: [], rhs: [] },
      equalities: {
        coefficients: [
          [link, -1, 0],
          [0, link, -1],
        ],
        rhs: [0, 0],
      },
      bounds: [wide, wide, wide],
    };
    checkStationary(chained, [0, 0, 0], "x = [0, 0, 0], objective 0");
    assert.throws(() => checkStationary(chained, [2 ** -48, 2 ** -24, 1], "x₃ = 1, objective 0.5"));
  });
});

describe("the KKT check takes no certificate its arithmetic cannot hold", () => {
  const twoBox = { lower: -2, upper: 2 };

  it("reject a point whose gradient terms overflow", () => {
    const overflowing: QuadraticProgramSpec = {
      q: [
        [1e308, 0],
        [0, 0],
      ],
      c: [-9e307, 0],
      inequalities: { coefficients: [[-1, 1]], rhs: [-1] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [twoBox, twoBox],
    };
    assert.throws(() => checkStationary(overflowing, [1, 0], "x = [1, 0], [0.9, −0.2] lower"));
  });

  it("reject a point whose weight vanishes from an entry by underflow", () => {
    const underflowing: QuadraticProgramSpec = {
      q: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      c: [-(2 ** -600), 0, 1],
      inequalities: { coefficients: [[1, 2 ** -476, 0]], rhs: [0] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: -1, upper: 2 ** 544 },
        { lower: -(2 ** 1020), upper: 1 },
        { lower: 0, upper: 1 },
      ],
    };
    assert.throws(() => checkStationary(underflowing, [0, 0, 0], "x = [0, 0, 0], [2⁵⁴⁴, −2¹⁰²⁰, 0] lower"));
  });

  it("still pass main's certificate at either end of the doubles", () => {
    const single = (c: number): QuadraticProgramSpec => ({
      q: [[0]],
      c: [c],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [{ lower: 0, upper: 1 }],
    });
    checkStationary(single(2 ** -1023), [0], "a subnormal multiplier, exact");
    checkStationary(single(1e308), [0], "a multiplier whose entry size overflows, exact");
  });
});

describe("the KKT check holds the gradient's own arithmetic too", () => {
  it("reject a point whose gradient entry vanishes by underflow", () => {
    const unit = { lower: 0, upper: 1 };
    const vanishing: QuadraticProgramSpec = {
      q: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 2 ** -600],
      ],
      c: [1, 1e-15, 0],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [unit, unit, { lower: -1, upper: 1 }],
    };
    checkStationary(vanishing, [0, 0, 0], "x = [0, 0, 0], the optimum");
    assert.throws(() => checkStationary(vanishing, [0, 0, 2 ** -476], "x₃ = 2⁻⁴⁷⁶, its gradient 2⁻¹⁰⁷⁶ lost"));
  });
});

describe("the KKT check holds the weights it drops as rounding to that rounding", () => {
  it("reject a descent left unexplained where the dropped weight acted, beside an entry with large terms", () => {
    const large = 2 ** 30;
    const gap = 2 ** -20;
    const beside: QuadraticProgramSpec = {
      q: [
        [large, large, 0],
        [large, large, 0],
        [0, 0, 0],
      ],
      c: [-1, 1, 0],
      inequalities: { coefficients: [[1, 1 - gap, 1]], rhs: [gap] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: -2, upper: 2 },
        { lower: -2, upper: 2 },
        { lower: -2, upper: 2 },
      ],
    };
    assert.throws(() => checkStationary(beside, [1, -1, 0], "x = [1, −1, 0], falling along [1, −1, −1]"));
  });
});

describe("the KKT check holds the fitted weights as they are to rounding too", () => {
  it("reject a descent the fit leaves within SLACK but well beyond rounding", () => {
    const wide = 2 ** 30;
    const steep = 2 ** 48;
    const nearlyBalanced: QuadraticProgramSpec = {
      q: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      c: [-1, -1 - 2 ** -30, steep],
      inequalities: { coefficients: [[1, 1, 0]], rhs: [0] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: -wide, upper: wide },
        { lower: -wide, upper: wide },
        { lower: 0, upper: 1 },
      ],
    };
    assert.throws(() => checkStationary(nearlyBalanced, [0, 0, 0], "x = [0, 0, 0], falling along [−1, 1, 0]"));
  });
});

describe("the KKT check takes no new certificate for a gradient summed past its rounding", () => {
  it("reject a descent that hundreds of rounded-away gradient terms hide", () => {
    const size = 772;
    const tiny = 2 ** -53;
    const last = size - 1;
    const isTail = (at: number): boolean => at >= 3 && at < last;
    const entry = (row: number, column: number): number => {
      if (row === 0 && column === 0) return 2 ** -90;
      if (row === 2 && column === 2) return 2 ** 91;
      if ((row === 0 && column === 2) || (row === 2 && column === 0)) return 1;
      if (row === column && isTail(row)) return 1;
      if ((row === 0 && isTail(column)) || (column === 0 && isTail(row))) return tiny;
      return 0;
    };
    const far = 2 ** 50;
    const summedAway: QuadraticProgramSpec = {
      q: Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => entry(row, column))),
      c: Array.from({ length: size }, (_, at) => [0, 1, -(2 ** 91)][at] ?? (at === last ? 2 ** 48 : -1)),
      inequalities: { coefficients: [Array.from({ length: size }, (_, at) => (at < 2 ? -1 : 0))], rhs: [0] },
      equalities: { coefficients: [], rhs: [] },
      bounds: Array.from({ length: size }, (_, at) => ({ lower: at === last ? 0 : -far, upper: far })),
    };
    const x = Array.from({ length: size }, (_, at) => (at >= 2 && at < last ? 1 : 0));
    assert.throws(() => checkStationary(summedAway, x, "the first gradient entry exactly 1 + 3·2⁻⁴⁵, summed as 1"));
  });
});

describe("the KKT check leaves room in CLOSE_SHARE for the rounding of its own sums", () => {
  it("reject a descent that rounded-away gradient terms and the residual hide together", () => {
    const size = 63;
    const unit = 2 ** -53;
    const isTail = (at: number): boolean => at >= 3;
    const entry = (row: number, column: number): number => {
      if (row === 0 && column === 0) return 2 ** -90;
      if (row === 2 && column === 2) return 2 ** 91;
      if ((row === 0 && column === 2) || (row === 2 && column === 0)) return 1;
      if (row === column && isTail(row)) return 1;
      if ((row === 0 && isTail(column)) || (column === 0 && isTail(row))) return unit;
      return 0;
    };
    const far = 2 ** 50;
    const stacked: QuadraticProgramSpec = {
      q: Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => entry(row, column))),
      c: Array.from({ length: size }, (_, at) => [0, 1 - 504 * unit, 0][at] ?? -1),
      inequalities: { coefficients: [Array.from({ length: size }, (_, at) => (at < 2 ? -1 : 0))], rhs: [0] },
      equalities: { coefficients: [], rhs: [] },
      bounds: Array.from({ length: size }, (_, at) => ({ lower: at === 2 ? 1 : -far, upper: far })),
    };
    const x = Array.from({ length: size }, (_, at) => (at >= 2 ? 1 : 0));
    assert.throws(() => checkStationary(stacked, x, "the residuals 312·2⁻⁵³ exactly, 252·2⁻⁵³ as summed"));
  });
});
