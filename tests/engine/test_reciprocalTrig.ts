// COT, CSC, SEC, COTH, CSCH, SECH, ACOT and ACOTH (#334), against Microsoft's examples, and the
// trigonometric family answering element by element. The generated checks: each reciprocal times its
// function is 1, and COT(ACOT(x)) is x. Rerun with TRIG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  arcCotangent,
  cosecant,
  cotangent,
  hyperbolicCosecant,
  hyperbolicCotangent,
  hyperbolicSecant,
  secant,
} from "../../src/engine/functions/trigonometry-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const near = (actual: unknown, expected: number, relative: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= Math.abs(expected) * relative;

describe("Microsoft's examples", () => {
  it("to the digits the pages show", () => {
    const cases: [string, number][] = [
      ["=COT(30)", -0.156],
      ["=COT(45)", 0.617],
      ["=CSC(15)", 1.538],
      ["=SEC(45)", 1.903],
      ["=COTH(2)", 1.037],
      ["=CSCH(1.5)", 0.4696],
      ["=SECH(45)", 5.73e-20],
      ["=ACOT(2)", 0.4636],
      ["=ACOTH(6)", 0.168],
    ];
    cases.forEach(([formula, expected]) => assert.ok(near(formulaValue(formula), expected, 2e-3), formula));
  });
});

describe("domains", () => {
  it("#DIV/0! at 0 for COT, CSC, COTH and CSCH, and #NUM! from 2^27 for the circular ones or for ACOTH within 1", () => {
    ["=COT(0)", "=CSC(0)", "=COTH(0)", "=CSCH(0)"].forEach((formula) => assert.equal(formulaValue(formula), "#DIV/0!", formula));
    ["=COT(2^27)", "=SEC(-2^27)", "=CSC(2^27)", "=ACOTH(0.5)", "=ACOTH(1)", "=ACOTH(-1)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
    assert.equal(formulaValue("=SEC(0)"), 1);
    assert.ok(near(formulaValue("=ACOT(0)"), Math.PI / 2, 1e-12));
    assert.equal(formulaValue('=COT("a")'), "#VALUE!");
  });
});

describe("element by element", () => {
  it("for the new functions and the ones that were there", () => {
    assert.deepEqual(spilledBeside("=SIN({0,1})", [[""]]), [[0, Math.sin(1)]]);
    assert.deepEqual(spilledBeside("=COS(A1:A2)", [[0], [1]]), [[1], [Math.cos(1)]]);
    assert.deepEqual(spilledBeside("=COT({1,2})", [[""]]), [[1 / Math.tan(1), 1 / Math.tan(2)]]);
  });
});

const baseSeed = Number(process.env["TRIG_SEED"] ?? Date.now() % 1_000_000);

describe(`generated angles (seed ${baseSeed})`, () => {
  it("a reciprocal times its function is 1, and COT undoes ACOT", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const x = (random() - 0.5) * 20 || 0.5;
      const pairs: [number | unknown, number][] = [
        [cotangent(x), Math.tan(x)],
        [cosecant(x), Math.sin(x)],
        [secant(x), Math.cos(x)],
        [hyperbolicCotangent(x), Math.tanh(x)],
        [hyperbolicCosecant(x), Math.sinh(x)],
        [hyperbolicSecant(x), Math.cosh(x)],
      ];
      pairs.forEach(([reciprocal, value]) => assert.ok(typeof reciprocal === "number" && Math.abs(reciprocal * value - 1) < 1e-9, `seed ${baseSeed}: ${x}`));
      const back = cotangent(arcCotangent(x));
      assert.ok(typeof back === "number" && Math.abs(back - x) < 1e-6 * Math.max(1, Math.abs(x)), `seed ${baseSeed}: ${x}`);
    });
  });
});
