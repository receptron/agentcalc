// COMBINA and MULTINOMIAL (#341), against Microsoft's examples.
// The generated checks: COMBINA(n,k) is COMBIN(n+k−1,k); MULTINOMIAL(a,b) is COMBIN(a+b,a), and
// MULTINOMIAL(a,b,c) is MULTINOMIAL(a+b,c)·MULTINOMIAL(a,b). Rerun with COMBINA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { combinationsWithRepetition, multinomial } from "../../src/engine/functions/integer-math.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("COMBINA", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(formulaValue("=COMBINA(4,3)"), 20);
    assert.equal(formulaValue("=COMBINA(10,3)"), 220);
  });

  it("truncates its arguments, and choosing none is 1", () => {
    assert.equal(formulaValue("=COMBINA(4.9,3.9)"), 20);
    assert.equal(combinationsWithRepetition(0, 0), 1);
    assert.equal(combinationsWithRepetition(5, 0), 1);
  });

  it("is #NUM! for a negative, chosen past number, or an answer past the largest double", () => {
    ["=COMBINA(-1,0)", "=COMBINA(3,-1)", "=COMBINA(2,3)", "=COMBINA(1E10,1E10)"].forEach((formula) => assert.equal(formulaValue(formula), "#NUM!", formula));
    assert.equal(formulaValue('=COMBINA("a",1)'), "#VALUE!");
  });

  it("is evaluated element by element over an array", () => {
    assert.deepEqual(spilledBeside("=COMBINA({4,10},3)", [[""]]), [[20, 220]]);
  });
});

describe("MULTINOMIAL", () => {
  it("answers Microsoft's example, and reads ranges", () => {
    assert.equal(formulaValue("=MULTINOMIAL(2,3,4)"), 1260);
    assert.equal(valueBelow([[2], [3], [4]], "=MULTINOMIAL(A1:A3)"), 1260);
    assert.equal(formulaValue("=MULTINOMIAL(5)"), 1);
    assert.equal(formulaValue("=MULTINOMIAL(0,0)"), 1);
  });

  it("truncates its arguments", () => {
    assert.equal(formulaValue("=MULTINOMIAL(2.9,3.9,4.9)"), 1260);
  });

  it("is #NUM! for a negative or an answer past the largest double", () => {
    assert.equal(formulaValue("=MULTINOMIAL(2,-1)"), "#NUM!");
    assert.equal(formulaValue("=MULTINOMIAL(600,600)"), "#NUM!");
    assert.equal(formulaValue('=MULTINOMIAL("a",1)'), "#VALUE!");
  });
});

// Past 2^53 the two products round their factors in a different order.
const RELATIVE_TOLERANCE = 1e-12;
const baseSeed = Number(process.env.COMBINA_SEED ?? Date.now() % 1_000_000);

describe(`identities (seed ${baseSeed})`, () => {
  it("hold for generated whole numbers", () => {
    const random = seededRandom(baseSeed);
    const whole = (top: number): number => Math.floor(random() * top);
    Array.from({ length: 200 }).forEach(() => {
      const [a, b, c] = [whole(30), whole(30), whole(30)];
      const message = `seed ${baseSeed}: ${a}, ${b}, ${c}`;
      if (a >= b) assert.equal(combinationsWithRepetition(a, b), b === 0 ? 1 : formulaValue(`=COMBIN(${a + b - 1},${b})`), message);
      assert.equal(multinomial([a, b]), formulaValue(`=COMBIN(${a + b},${a})`), message);
      const split = Number(multinomial([a + b, c])) * Number(multinomial([a, b]));
      assert.ok(Math.abs(Number(multinomial([a, b, c])) - split) <= split * RELATIVE_TOLERANCE, message);
    });
  });
});
