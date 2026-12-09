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

  it("chooses more than there are, as Excel does, but none from nothing", () => {
    assert.equal(formulaValue("=COMBINA(3,5)"), 21);
    assert.equal(formulaValue("=COMBINA(TRUE,200)"), 1);
    assert.equal(formulaValue("=COMBINA(0,3)"), "#NUM!");
  });

  it("is #NUM! for a negative, a count Excel does not hold in 32 bits, or an answer past the largest double", () => {
    ["=COMBINA(-1,0)", "=COMBINA(3,-1)", "=COMBINA(2147483646,2)", "=COMBINA(1E10,1E10)", "=COMBINA(1.7976931348623157E308,1.7976931348623157E308)"].forEach(
      (formula) => assert.equal(formulaValue(formula), "#NUM!", formula),
    );
    assert.equal(formulaValue('=COMBINA("a",1)'), "#VALUE!");
  });

  it("is evaluated element by element over an array", () => {
    assert.deepEqual(spilledBeside("=COMBINA({4,10},3)", [[""]]), [[20, 220]]);
  });
});

describe("exactness", () => {
  it("rounds an exact count once, so a whole answer below 2^53 is exact", () => {
    assert.equal(formulaValue("=COMBINA(30,27)"), 7384942649010080);
    assert.equal(formulaValue("=COMBIN(56,27)"), 7384942649010080);
    assert.equal(formulaValue("=MULTINOMIAL(12,97)"), 3133614810784185);
  });

  it("answers a count just below the largest double that a running quotient overflowed on", () => {
    assert.ok(Number.isFinite(formulaValue("=COMBIN(1029,514)")));
  });

  it("matches Pascal's triangle up to 2^53 and past it", () => {
    const rows = Array.from({ length: PASCAL_ROWS }).reduce<bigint[][]>((triangle, _, n) => {
      const above = triangle[n - 1] ?? [];
      return triangle.concat([Array.from({ length: n + 1 }, (__, k) => (k === 0 || k === n ? 1n : (above[k - 1] ?? 0n) + (above[k] ?? 0n)))]);
    }, []);
    rows.forEach((row, n) => row.forEach((count, k) => assert.equal(formulaValue(`=COMBIN(${n},${k})`), Number(count), `COMBIN(${n},${k})`)));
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
    assert.equal(formulaValue("=MULTINOMIAL(1.7976931348623157E308,1.7976931348623157E308)"), "#NUM!");
    assert.equal(formulaValue("=MULTINOMIAL(1E308,1)"), 1e308);
    assert.equal(formulaValue("=MULTINOMIAL(1.7976931348623157E308)"), 1);
    assert.equal(formulaValue("=MULTINOMIAL(1.7976931348623157E308,0)"), 1);
    assert.equal(formulaValue("=COMBIN(1.7976931348623157E308,0)"), "#NUM!");
    assert.equal(formulaValue('=MULTINOMIAL("a",1)'), "#VALUE!");
  });
});

const PASCAL_ROWS = 70;
// Past 2^53 the two products round their factors in a different order.
const RELATIVE_TOLERANCE = 1e-12;
const baseSeed = Number(process.env["COMBINA_SEED"] ?? Date.now() % 1_000_000);

describe(`identities (seed ${baseSeed})`, () => {
  it("hold for generated whole numbers", () => {
    const random = seededRandom(baseSeed);
    const whole = (top: number): number => Math.floor(random() * top);
    Array.from({ length: 200 }).forEach(() => {
      const [a, b, c] = [whole(30), whole(30), whole(30)];
      const message = `seed ${baseSeed}: ${a}, ${b}, ${c}`;
      assert.equal(String(combinationsWithRepetition(a, b)), String(b === 0 ? 1 : formulaValue(`=COMBIN(${a + b - 1},${b})`)), message);
      assert.equal(multinomial([a, b]), formulaValue(`=COMBIN(${a + b},${a})`), message);
      const split = Number(multinomial([a + b, c])) * Number(multinomial([a, b]));
      assert.ok(Math.abs(Number(multinomial([a, b, c])) - split) <= split * RELATIVE_TOLERANCE, message);
    });
  });
});
