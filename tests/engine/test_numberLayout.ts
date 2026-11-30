// A number section's digit placeholders, commas, percent and exponent form, against the examples
// on Microsoft's "Review guidelines for customizing a number format" page.
// The generated checks: what the layout writes reads back as the rounded number.
// Rerun with NUMBERLAYOUT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readNumberLayout, writeNumberLayout } from "../../src/engine/numberLayout.ts";
import { roundTo } from "../../src/engine/math-ops.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const written = (value: number, code: string): string | null => {
  const layout = readNumberLayout(code);
  return layout ? writeNumberLayout(layout, value) : null;
};

describe("digit placeholders", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(written(1234.59, "####.#"), "1234.6");
    assert.equal(written(8.9, "#.000"), "8.900");
    assert.equal(written(0.631, "0.#"), "0.6");
    assert.equal(written(12, "#.0#"), "12.0");
    assert.equal(written(1234.568, "#.0#"), "1234.57");
  });

  it("lines up decimals with ?", () => {
    assert.equal(written(44.398, "???.???"), " 44.398");
    assert.equal(written(102.65, "???.???"), "102.65 ");
    assert.equal(written(2.8, "???.???"), "  2.8  ");
  });

  it("writes no 0 under # for a number below one, and the whole digits before a bare point", () => {
    assert.equal(written(0.5, "#.00"), ".50");
    assert.equal(written(0, "#"), "");
    assert.equal(written(12.5, ".00"), "12.50");
    assert.equal(written(2, "0.##"), "2.");
  });

  it("fills placeholders from the right across text, the first one taking what is left", () => {
    assert.equal(written(5551234567, "(000) 000-0000"), "(555) 123-4567");
    assert.equal(written(1234567, "000-0000"), "123-4567");
    assert.equal(written(123, "00000"), "00123");
    assert.equal(written(123456, "0-0"), "12345-6");
  });
});

describe("commas", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(written(12000, "#,###"), "12,000");
    assert.equal(written(12000, "#,"), "12");
    assert.equal(written(12200000, "0.0,,"), "12.2");
  });

  it("groups the padding zeros too, and scales after decimals", () => {
    assert.equal(written(7, "0,000"), "0,007");
    assert.equal(written(1234567, "#,##0,"), "1,235");
    assert.equal(written(999, "#,##0,"), "1");
    assert.equal(written(1234567, "0.0,,"), "1.2");
  });

  it("writes a comma that follows no placeholder as text", () => {
    assert.equal(written(5, ",0"), ",5");
  });
});

describe("percent and exponent form", () => {
  it("scales by a hundred for each %", () => {
    assert.equal(written(0.1234, "0.0%"), "12.3%");
    assert.equal(written(0.01, "0%%"), "100%%");
  });

  it("writes the exponent with its sign and width", () => {
    assert.equal(written(12345, "0.00E+00"), "1.23E+04");
    assert.equal(written(0.000123, "0.0E-0"), "1.2E-4");
    assert.equal(written(12345, "0.0E-0"), "1.2E4");
    assert.equal(written(0, "0.00E+00"), "0.00E+00");
    assert.equal(written(1e21, "0.00e+00"), "1.00e+21");
  });

  it("carries the mantissa to the next power when rounding reaches ten", () => {
    assert.equal(written(9.999, "0.00E+00"), "1.00E+01");
    assert.equal(written(999.96, "##0.0E+0"), "1.0E+3");
  });

  it("keeps the exponent a multiple of the integer placeholders in engineering form", () => {
    assert.equal(written(12345, "##0.0E+0"), "12.3E+3");
    assert.equal(written(0.00123, "##0.0E+0"), "1.2E-3");
    assert.equal(written(123456789, "##0.00E+00"), "123.46E+06");
  });
});

describe("readNumberLayout declines", () => {
  it("a code without placeholders, a fraction, a fill, @ or a bracket", () => {
    ["", "x", "# ?/?", "*-0", "0@", "[h]0", "0]"].forEach((code) => assert.equal(readNumberLayout(code), null, code));
  });

  it("grouping across text, and an exponent whose mantissa it cannot place", () => {
    assert.equal(readNumberLayout("#,##0-000"), null);
    assert.equal(readNumberLayout(".00E+00"), null);
    assert.equal(readNumberLayout("00.0E+0"), null);
  });

  it("more than 127 decimals when writing", () => {
    const layout = readNumberLayout(`0.${"0".repeat(128)}`);
    assert.ok(layout);
    assert.equal(writeNumberLayout(layout, 1), null);
  });
});

describe("through TEXT", () => {
  it("writes a phone number, a scaled amount and exponent form", () => {
    assert.equal(formulaValue('=TEXT(5551234567,"(000) 000-0000")'), "(555) 123-4567");
    assert.equal(formulaValue('=TEXT(1234567,"0.0,,""M""")'), "1.2M");
    assert.equal(formulaValue('=TEXT(-12345,"0.00E+00")'), "-1.23E+04");
    assert.equal(formulaValue('=TEXT(-0.001,"0.0E+0")'), "-1.0E-3");
  });
});

const baseSeed = Number(process.env.NUMBERLAYOUT_SEED ?? Date.now() % 1_000_000);

describe(`read back (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const sample = (): number => Math.round(random() * 10 ** Math.floor(random() * 12)) / 10 ** Math.floor(random() * 6);

  it("zeros and grouping write the number rounded to the decimals", () => {
    Array.from({ length: 1000 }).forEach(() => {
      const [value, decimals] = [sample(), Math.floor(random() * 5)];
      const fraction = decimals === 0 ? "" : `.${"0".repeat(decimals)}`;
      const plain = written(value, `0${fraction}`);
      assert.equal(Number(plain), roundTo(value, decimals), `seed ${baseSeed}: ${value} 0${fraction}`);
      assert.equal(written(value, `#,##0${fraction}`)?.replaceAll(",", ""), plain, `seed ${baseSeed}: ${value}`);
    });
  });

  it("exponent form reads back within its decimals", () => {
    Array.from({ length: 1000 }).forEach(() => {
      const [value, decimals] = [sample(), 1 + Math.floor(random() * 4)];
      const text = written(value, `0.${"0".repeat(decimals)}E+00`) ?? "";
      const [mantissa = "", exponent = ""] = text.split("E");
      assert.ok(value === 0 || (Number(mantissa) >= 1 && Number(mantissa) < 10), `seed ${baseSeed}: ${value} → ${text}`);
      // An exact half rounds away from zero, so allow the half itself and the binary error of the subtraction.
      const tolerance = 0.5 * 10 ** (Number(exponent) - decimals) * (1 + 1e-9);
      assert.ok(Math.abs(Number(text) - value) <= tolerance, `seed ${baseSeed}: ${value} → ${text}`);
    });
  });
});
