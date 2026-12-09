// CEILING.MATH, FLOOR.MATH, CEILING.PRECISE, FLOOR.PRECISE and ISO.CEILING (#325), against Microsoft's
// examples. The generated checks: the answer is a multiple of the significance on the right side of
// the number, less than one step away; the .MATH forms with mode 0 are the .PRECISE forms; a mode
// swaps the direction for a negative number. Rerun with ROUNDING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ceilingMath, ceilingPrecise, floorMath, floorPrecise } from "../../src/engine/functions/rounding-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("Microsoft's examples", () => {
  it("CEILING.MATH and FLOOR.MATH", () => {
    assert.deepEqual(["=CEILING.MATH(24.3,5)", "=CEILING.MATH(6.7)", "=CEILING.MATH(-8.1,2)", "=CEILING.MATH(-5.5,2,-1)"].map(formulaValue), [25, 7, -8, -6]);
    assert.deepEqual(["=FLOOR.MATH(24.3,5)", "=FLOOR.MATH(6.7)", "=FLOOR.MATH(-8.1,2)", "=FLOOR.MATH(-5.5,2,-1)"].map(formulaValue), [20, 6, -10, -4]);
  });

  it("CEILING.PRECISE, ISO.CEILING and FLOOR.PRECISE", () => {
    const signs = ["(4.3)", "(-4.3)", "(4.3,2)", "(4.3,-2)", "(-4.3,2)", "(-4.3,-2)"];
    assert.deepEqual(
      signs.map((args) => formulaValue(`=CEILING.PRECISE${args}`)),
      [5, -4, 6, 6, -4, -4],
    );
    assert.deepEqual(
      signs.map((args) => formulaValue(`=ISO.CEILING${args}`)),
      [5, -4, 6, 6, -4, -4],
    );
    assert.deepEqual(
      ["(-3.2,-1)", "(3.2,1)", "(-3.2,1)", "(3.2,-1)", "(3.2)"].map((args) => formulaValue(`=FLOOR.PRECISE${args}`)),
      [-4, 3, -4, 3, 3],
    );
  });
});

describe("edges", () => {
  it("give 0 for a significance of 0, round decimals at Excel's precision, and answer per element", () => {
    assert.equal(formulaValue("=CEILING.MATH(5,0)"), 0);
    assert.equal(formulaValue("=FLOOR.PRECISE(5,0)"), 0);
    assert.equal(formulaValue("=FLOOR.MATH(1.58,0.1)"), 1.5);
    assert.equal(formulaValue("=CEILING.MATH(0.234,0.01)"), 0.24);
    assert.deepEqual(spilledBeside("=CEILING.MATH({1.2,2.5,-3.1})", [[""]]), [[2, 3, -3]]);
  });

  it("answer an argument's error, and #VALUE! for text", () => {
    assert.equal(formulaValue('=CEILING.MATH("a")'), "#VALUE!");
    assert.equal(formulaValue("=FLOOR.MATH(1/0)"), "#DIV/0!");
  });
});

const baseSeed = Number(process.env["ROUNDING_SEED"] ?? Date.now() % 1_000_000);
const TOLERANCE = 1e-9;

describe(`generated numbers (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const sample = (): [number, number] => [Math.round((random() - 0.5) * 2000) / 8, [0.5, 1, 2, 3, 5, -2, 0.25][Math.floor(random() * 7)] ?? 1];

  it("land on a multiple on the right side, within one step", () => {
    Array.from({ length: 2000 }).forEach(() => {
      const [value, significance] = sample();
      const step = Math.abs(significance);
      const [up, down] = [ceilingPrecise(value, significance), floorPrecise(value, significance)];
      [up, down].forEach((answer) => assert.ok(Math.abs(answer / step - Math.round(answer / step)) < TOLERANCE, `seed ${baseSeed}: ${value} ${significance}`));
      assert.ok(up >= value - TOLERANCE && up - value < step, `seed ${baseSeed}: up ${value} ${significance}`);
      assert.ok(down <= value + TOLERANCE && value - down < step, `seed ${baseSeed}: down ${value} ${significance}`);
    });
  });

  it("agree with the PRECISE forms at mode 0, and swap direction for a negative number with a mode", () => {
    Array.from({ length: 2000 }).forEach(() => {
      const [value, significance] = sample();
      assert.equal(ceilingMath(value, significance, 0), ceilingPrecise(value, significance), `seed ${baseSeed}: ${value}`);
      assert.equal(floorMath(value, significance, 0), floorPrecise(value, significance), `seed ${baseSeed}: ${value}`);
      const expectedUp = value < 0 ? floorPrecise(value, significance) : ceilingPrecise(value, significance);
      assert.equal(ceilingMath(value, significance, 1), expectedUp, `seed ${baseSeed}: ${value}`);
    });
  });
});
