// Fraction codes (#286) in TEXT and a cell's display.
// The generated check: the chosen fraction is the last continued-fraction convergent in bounds, so
// q·x is as close to a whole number as for any denominator in bounds, found by trying them all.
// Rerun with FRACTION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closestFraction, readFractionLayout, writeFraction } from "../../src/engine/fractionLayout.ts";
import { formatNumber } from "../../src/engine/formatter.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const written = (value: number, code: string): string | null => {
  const layout = readFractionLayout(code);
  return layout ? writeFraction(layout, value) : null;
};

describe("fractions", () => {
  it("write a mixed number with the last convergent in bounds", () => {
    assert.equal(written(1.25, "# ?/?"), "1 1/4");
    assert.equal(written(314159 / 100000, "# ???/???"), "3  16/113");
    assert.equal(written(Math.PI, "# ??/??"), "3  1/7 ");
    assert.equal(written(0.1, "# ?/?"), "0    ");
    assert.equal(written(0.99, "00 00/00"), "00 98/99");
  });

  it("line the numerator up on the right and the denominator on the left", () => {
    assert.equal(written(1.25, "# ??/??"), "1  1/4 ");
    assert.equal(written(0.5, "# ?/?"), " 1/2");
  });

  it("round to a written denominator, and write an improper fraction without integer placeholders", () => {
    assert.equal(written(0.3, "# ?/4"), " 1/4");
    assert.equal(written(0.75, "?/8"), "6/8");
    assert.equal(written(1.25, "?/?"), "5/4");
    assert.equal(written(5, "0/0"), "5/1");
  });

  it("leave spaces for a fraction that rounds to nothing, and carry one that rounds to a whole", () => {
    assert.equal(written(2, "# ?/?"), "2    ");
    assert.equal(written(1.99, "# ?/?"), "2    ");
    assert.equal(written(0, "# ?/?"), "0    ");
  });

  it("keep literal text and group the integer", () => {
    assert.equal(written(5.5, "0  ?/?"), "5  1/2");
    assert.equal(written(1234.5, "#,##0 ?/?"), "1,234 1/2");
  });

  it("are no fraction code without placeholders on both sides of the slash", () => {
    ["m/d/yyyy", "0.00", "/?", "?/", "# ?/? ?/?"].forEach((code) => assert.equal(readFractionLayout(code), null, code));
  });
});

describe("TEXT and the cell display", () => {
  it("write fractions, a negative one with its minus", () => {
    assert.equal(formulaValue('=TEXT(1.25,"# ?/?")'), "1 1/4");
    assert.equal(formulaValue('=TEXT(-1.5,"# ?/?")'), "-1 1/2");
    assert.equal(formatNumber(1.25, "# ?/?"), "1 1/4");
    assert.equal(formatNumber(43832, "m/d/yyyy"), "1/2/2020");
  });
});

const baseSeed = Number(process.env["FRACTION_SEED"] ?? Date.now() % 1_000_000);

describe(`closestFraction (seed ${baseSeed})`, () => {
  it("leaves q·x as close to a whole number as any denominator up to the limit does", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 1000 }).forEach(() => {
      const value = random() * 3;
      const limit = [9, 99][Math.floor(random() * 2)] ?? 9;
      const chosen = closestFraction(value, limit);
      assert.ok(chosen.denominator >= 1 && chosen.denominator <= limit, `seed ${baseSeed}: ${value}`);
      const best = Math.min(...Array.from({ length: limit }, (_, index) => Math.abs((index + 1) * value - Math.round((index + 1) * value))));
      assert.ok(Math.abs(chosen.denominator * value - chosen.numerator) <= best + 1e-9, `seed ${baseSeed}: ${value} limit ${limit}`);
    });
  });
});
