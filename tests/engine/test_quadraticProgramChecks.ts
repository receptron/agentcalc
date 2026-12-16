/**
 * The QUADPROG test checkers (feasibility and KKT) against hand-built points: each accepts the optimum and rejects
 * a point that is off, so a loose allowance cannot let a wrong answer through.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { solveQuadraticProgram, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { checkFeasible, checkStationary, mappedBackSlack, spilled } from "./quadraticProgramChecks.ts";

describe("the feasibility and KKT checks hold a row of small figures to its own size", () => {
  const tinyRow: QuadraticProgramSpec = {
    q: [[0]],
    c: [-1],
    inequalities: { coefficients: [[1e-10]], rhs: [1e-10] },
    equalities: { coefficients: [], rhs: [] },
    bounds: [{ lower: 0, upper: 2 }],
  };

  it("pass the optimum", () => {
    checkFeasible(tinyRow, [1], "x = 1");
    checkStationary(tinyRow, [1], "x = 1");
  });

  it("reject a point past the row and a point with the row slack", () => {
    assert.throws(() => checkFeasible(tinyRow, [2], "x = 2"));
    assert.throws(() => checkStationary(tinyRow, [0], "x = 0"));
  });

  it("reject a point short of optimal beside a large variable the gradient does not depend on", () => {
    const pinnedLarge: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 0],
      ],
      c: [1, -1],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: 1e9, upper: 1e9 },
        { lower: 0, upper: 10 },
      ],
    };
    checkStationary(pinnedLarge, [1e9, 10], "x2 = 10");
    assert.throws(() => checkStationary(pinnedLarge, [1e9, 0], "x2 = 0"));
  });
});

describe("the feasibility and KKT checks hold each entry to its own size beside a large one", () => {
  it("reject a row or gradient entry that is off beside an unrelated large one", () => {
    const unitBoxes = [
      { lower: 0, upper: 1 },
      { lower: 0, upper: 1 },
    ];
    const zero = [
      [0, 0],
      [0, 0],
    ];
    const none = { coefficients: [], rhs: [] };
    const pinnedRow: QuadraticProgramSpec = {
      q: zero,
      c: [0, 1],
      inequalities: none,
      equalities: { coefficients: [[0, 1]], rhs: [1] },
      bounds: [{ lower: 2e9, upper: 2e9 }, unitBoxes[1] ?? { lower: 0, upper: 1 }],
    };
    checkFeasible(pinnedRow, [2e9, 1], "x2 = 1");
    assert.throws(() => checkFeasible(pinnedRow, [2e9, 0], "x2 = 0"));
    const largeCost: QuadraticProgramSpec = { q: zero, c: [2e9, -1], inequalities: none, equalities: none, bounds: unitBoxes };
    checkStationary(largeCost, [0, 1], "x = [0, 1]");
    assert.throws(() => checkStationary(largeCost, [0, 0], "x = [0, 0]"));
  });
});

describe("the KKT check takes no weight on a row slack beyond the documented resolution", () => {
  it("reject a slack row whose large weight would certify a point far from optimal", () => {
    const nearlyParallel = 2 ** -19;
    const problem: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 0],
      ],
      c: [0, -1],
      inequalities: { coefficients: [[1, 1 + nearlyParallel]], rhs: [2 + 2 * nearlyParallel] },
      equalities: { coefficients: [[1, 1]], rhs: [2] },
      bounds: [
        { lower: 0, upper: Infinity },
        { lower: 0, upper: Infinity },
      ],
    };
    const answer = solveQuadraticProgram(problem);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkStationary(problem, answer.x, "QUADPROG's answer");
    assert.throws(() => checkStationary(problem, [1, 1], "x = [1, 1], objective −1 against −2"));
  });

  it("reject that point beside a fixed variable whose large objective terms the row does not touch", () => {
    const nearlyParallel = 2 ** -19;
    const fixedAt = 32768;
    const padded: QuadraticProgramSpec = {
      q: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 2],
      ],
      c: [0, -1, -fixedAt],
      inequalities: { coefficients: [[1, 1 + nearlyParallel, 0]], rhs: [2 + 2 * nearlyParallel] },
      equalities: { coefficients: [[1, 1, 0]], rhs: [2] },
      bounds: [
        { lower: 0, upper: Infinity },
        { lower: 0, upper: Infinity },
        { lower: fixedAt, upper: fixedAt },
      ],
    };
    const answer = solveQuadraticProgram(padded);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkStationary(padded, answer.x, "QUADPROG's answer");
    assert.throws(() => checkStationary(padded, [1, 1, fixedAt], "x = [1, 1, 32768], objective −1 against −2 on the free part"));
    const inRow: QuadraticProgramSpec = {
      ...padded,
      inequalities: { coefficients: [[1, 1.03125, 1]], rhs: [fixedAt + 2.0625] },
    };
    const inRowAnswer = solveQuadraticProgram(inRow);
    assert.ok(!isSpreadsheetErrorValue(inRowAnswer));
    checkStationary(inRow, inRowAnswer.x, "QUADPROG's answer, the fixed variable in the row");
    assert.throws(() => checkStationary(inRow, [1, 1, fixedAt], "x = [1, 1, 32768], the fixed variable in the slack row"));
  });
});

describe("the KKT check reads activity from the rows that hold x and the variables they touch", () => {
  it("certify an optimum held by one row beside a redundant row with slack, without splitting the weight", () => {
    const redundant: QuadraticProgramSpec = {
      q: [[0]],
      c: [-1],
      inequalities: { coefficients: [[1], [1]], rhs: [1.0000005, 1] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [{ lower: 0, upper: Infinity }],
    };
    assert.deepEqual(spilled("=QUADPROG(0,-1,{1;1},{1.0000005;1})"), [1, -1]);
    checkStationary(redundant, [1], "x = 1, held by the second row");
    assert.throws(() => checkStationary(redundant, [0.5], "x = 0.5, inside both rows"));
  });

  it("read a row's activity from the variables solved with it, so a large uncoupled one does not widen it", () => {
    const nearlyParallel = 2 ** -22;
    const large = 2 ** 24;
    const outside: QuadraticProgramSpec = {
      q: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      c: [0, -1, 0],
      inequalities: { coefficients: [[1, 1 + nearlyParallel, 0]], rhs: [2 + 2 * nearlyParallel] },
      equalities: { coefficients: [[1, 1, 0]], rhs: [2] },
      bounds: [
        { lower: 0, upper: Infinity },
        { lower: 0, upper: Infinity },
        { lower: large, upper: large },
      ],
    };
    const answer = solveQuadraticProgram(outside);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkStationary(outside, answer.x, "QUADPROG's answer");
    assert.throws(() => checkStationary(outside, [1, 1, large], "x = [1, 1, 2^24], objective −1 against −2"));
  });
});

const NEARLY_PARALLEL = 2 ** -22;
const FIXED_LARGE = 2 ** 24;
const zeroQ = [
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
];
const besideFixedLarge = [
  { lower: 0, upper: Infinity },
  { lower: 0, upper: Infinity },
  { lower: FIXED_LARGE, upper: FIXED_LARGE },
];

describe("the checks link variables only through what the search solves together", () => {
  it("do not link a fixed variable through a row slack at x", () => {
    const redundantLink: QuadraticProgramSpec = {
      q: zeroQ,
      c: [0, -1, 0],
      inequalities: {
        coefficients: [
          [1, 1 + NEARLY_PARALLEL, 0],
          [1, 0, 1],
        ],
        rhs: [2 + 2 * NEARLY_PARALLEL, 2 * FIXED_LARGE],
      },
      equalities: { coefficients: [[1, 1, 0]], rhs: [2] },
      bounds: besideFixedLarge,
    };
    const answer = solveQuadraticProgram(redundantLink);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkStationary(redundantLink, answer.x, "QUADPROG's answer");
    assert.throws(() => checkStationary(redundantLink, [1, 1, FIXED_LARGE], "x = [1, 1, 2^24], objective −1 against −2"));
  });

  it("hold an equality to the variables it is solved with, not a fixed one beside it", () => {
    const twoEqualities: QuadraticProgramSpec = {
      q: zeroQ,
      c: [0, 1, 0],
      inequalities: { coefficients: [], rhs: [] },
      equalities: {
        coefficients: [
          [1, 1, 0],
          [1, 1 + NEARLY_PARALLEL, 0],
        ],
        rhs: [2, 2],
      },
      bounds: besideFixedLarge,
    };
    const answer = solveQuadraticProgram(twoEqualities);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkFeasible(twoEqualities, answer.x, "QUADPROG's answer");
    assert.throws(() => checkFeasible(twoEqualities, [1, 1, FIXED_LARGE], "x = [1, 1, 2^24], the second equality off"));
  });
});

describe("the box checks give each variable and each side its own allowance", () => {
  it("give each box side its own allowance, so a far upper bound does not loosen the lower one", () => {
    const small = 2 ** -22;
    const far = 2 ** 24;
    const sides: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 0],
      ],
      c: [0, 1],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [[1, -small]], rhs: [1] },
      bounds: [
        { lower: 1, upper: far },
        { lower: -2, upper: 2 },
      ],
    };
    const answer = solveQuadraticProgram(sides);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkFeasible(sides, answer.x, "QUADPROG's answer", mappedBackSlack(sides, answer.x));
    checkStationary(sides, answer.x, "QUADPROG's answer", mappedBackSlack(sides, answer.x));
    const offOptimal = [1 + small, 1];
    assert.throws(() => checkStationary(sides, offOptimal, "x2 = 1, objective 1 against −2", mappedBackSlack(sides, offOptimal)));
    const belowLower = [1 - small, -1];
    assert.throws(() => checkFeasible(sides, belowLower, "x1 below its lower bound", mappedBackSlack(sides, belowLower)));
  });

  it("hold each x to its own box allowance, so another variable's allowance does not loosen it", () => {
    const boxes: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 50],
      ],
      c: [-1, 0],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: -1, upper: 0 },
        { lower: 3, upper: 4 },
      ],
    };
    const ownSlack = [
      { lower: 0, upper: 0 },
      { lower: 1e-6, upper: 1e-6 },
    ];
    checkFeasible(boxes, [0, 3], "x = [0, 3]", ownSlack);
    checkStationary(boxes, [0, 3], "x = [0, 3]", ownSlack);
    assert.throws(() => checkFeasible(boxes, [5e-7, 3], "x1 past its upper bound", ownSlack));
    assert.throws(() => checkStationary(boxes, [-5e-7, 3], "x1 inside its box, gradient −1", ownSlack));
  });
});

describe("the KKT check weighs a multiplier by its contribution", () => {
  it("keep a tiny weight on a large normal, and still reject a point the same normals do not certify", () => {
    const free = { lower: -Infinity, upper: Infinity };
    const zero = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    const largeEquality = (c: number[]): QuadraticProgramSpec => ({
      q: [...zero, [0, 0, 0]],
      c,
      inequalities: { coefficients: [[-2, 3, 3]], rhs: [0] },
      equalities: {
        coefficients: [
          [1e7, -3, 3],
          [-1, 3, 0],
        ],
        rhs: [0, 0],
      },
      bounds: [free, free, { lower: -Infinity, upper: 0 }],
    });
    checkStationary(largeEquality([1, -2, -1]), [0, 0, 0], "−c = row/3 + second equality/3");
    assert.throws(() => checkStationary(largeEquality([-1, 2, 1]), [0, 0, 0], "the objective falls along the feasible ray"));
  });
});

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
