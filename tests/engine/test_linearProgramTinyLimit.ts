// The stated limit of LINPROG and MILP for rows and costs far below 1 (docs/functions.md): the simplex's absolute
// tolerance may read them as zero, and these programs scaled near 1 answer their optimum.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";

const spilled = (formula: string): unknown[] => spilledBeside(formula, [[""]]).flat();

const LIMITS: { tiny: string; tinyAnswer: unknown[]; scaled: string; optimum: unknown[] }[] = [
  { tiny: "=LINPROG(0,,,1E-10,1E-8)", tinyAnswer: ["#NUM!"], scaled: "=LINPROG(0,,,1,100)", optimum: [100, 0] },
  { tiny: "=LINPROG(-1E-12,,,,,{0,1})", tinyAnswer: [0, 0], scaled: "=LINPROG(-1,,,,,{0,1})", optimum: [1, -1] },
  { tiny: "=MILP({-1E-12,-2E-12},{1,1},{1.5},,,,{1,1})", tinyAnswer: [0, 0, 0], scaled: "=MILP({-1,-2},{1,1},{1.5},,,,{1,1})", optimum: [0, 1, -2] },
  {
    tiny: "=LINPROG({-1,-2},{1E-20,1E-20},{7.5E-20},,,{0,10})",
    tinyAnswer: ["#NUM!"],
    scaled: "=LINPROG({-1,-2},{1,1},{7.5},,,{0,10})",
    optimum: [0, 7.5, -15],
  },
];

describe("LINPROG and MILP with a row or c far below the simplex's tolerance (a stated limit)", () => {
  it("may read such a row or c as zero", () => {
    LIMITS.forEach(({ tiny, tinyAnswer }) => assert.deepEqual(spilled(tiny), tinyAnswer, tiny));
  });

  it("reads a reduced cost or a pivot of exactly 1E-9 as zero and one just above it as itself", () => {
    assert.deepEqual(spilled("=LINPROG(-1E-9,,,,,{0,1})"), [0, 0]);
    assert.deepEqual(spilled("=LINPROG(-1.01E-9,,,,,{0,1})"), [1, -1.01e-9]);
    assert.deepEqual(spilled("=LINPROG(-1,1E-9,1E-9)"), ["#NUM!"]);
    assert.deepEqual(spilled("=LINPROG(-1,1.01E-9,1.01E-9)"), [1, -1]);
  });

  it("may keep a worse whole point in MILP, whose branch and bound compares with its own absolute 1E-6", () => {
    assert.deepEqual(spilled("=MILP({-3E-8,-4E-8},{2,3},3,,,,1)"), [1, 0, -3e-8]);
    assert.deepEqual(spilled("=MILP({-3,-4},{2,3},3,,,,1)"), [0, 1, -4]);
  });

  it("answers the optimum once the row and its right side, or c, are scaled near 1", () => {
    LIMITS.forEach(({ scaled, optimum }) => assert.deepEqual(spilled(scaled), optimum, scaled));
  });
});
