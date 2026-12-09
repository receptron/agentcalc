// A number section's digit placeholders, commas, percent and exponent form, against the examples
// on Microsoft's "Review guidelines for customizing a number format" page.
// The generated checks: what the layout writes reads back as the rounded number.
// Rerun with NUMBERLAYOUT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readNumberLayout, writeNumberLayout } from "../../src/engine/numberLayout.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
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

  it("drops a comma among the decimals, a comma after them still scaling", () => {
    assert.equal(written(1234.5, "#.##0,00"), "1234.5000");
    assert.equal(written(1234.5, "0.0,0"), "1234.50");
    assert.equal(written(1234.5, "0.,0"), "1234.5");
    assert.equal(written(1234567, "0.0,"), "1234.6");
    assert.equal(written(1234567, "0.0,0,"), "1234.57");
  });

  it("groups across text between the integer placeholders, the text staying in place", () => {
    assert.equal(written(1234.5, "# ##0,00"), " 1,235");
    assert.equal(written(1234567, "#,##0-000"), "1,234-,567");
    assert.equal(written(1234, "#,#x#0"), "1,2x34");
    assert.equal(written(12, "0,0 00"), "0,0 12");
    assert.equal(written(1234567.891, "??x,0"), "1,234,56x8");
    assert.equal(written(7, "?,? ?0"), "    7");
  });
});

describe("decimal zeros after the last digit that is not zero", () => {
  it("write nothing under # and a space under ?, even before a 0", () => {
    assert.equal(written(1.5, "0.0#0"), "1.50");
    assert.equal(written(1.5, "0.0?0"), "1.5 0");
    assert.equal(written(1.05, "0.#0"), "1.05");
    assert.equal(written(1.5, "0.##0"), "1.50");
    assert.equal(written(1, "0.#0"), "1.0");
    assert.equal(written(1.234, "0.0#0"), "1.234");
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

// Excel's answers recorded on Mac en-US, Mac ja-JP and Win ja-JP (formulon's oracle: text_format, locale_tokens).
const RECORDED_EXPONENT_FORMS: readonly [number, string, string][] = [
  [123456, "00.0E+00", "12.3E+04"],
  [0.5, "000.0E+00", "500.0E-03"],
  [0, "##0.0E+0", "000.0E+0"],
  [0, "#.##E+00", "0.E+00"],
  [1234.5, "0,0E+00", "1,235E+00"],
  [0.5, "#.##E+00", "5.E-01"],
  [1, "##0.0E+0", "1.0E+0"],
  [0, "0E+00", "0E+00"],
];

describe("exponent form with several integer placeholders, and of 0", () => {
  it("answers as Excel recorded", () => {
    RECORDED_EXPONENT_FORMS.forEach(([value, code, text]) => assert.equal(written(value, code), text, `${value} ${code}`));
  });

  it("keeps the exponent a multiple of the integer placeholders, the zeros padding", () => {
    assert.equal(written(5, "000.0E+00"), "005.0E+00");
    assert.equal(written(0.000123, "00.00E+00"), "01.23E-04");
    assert.equal(written(99.96, "00.0E+00"), "01.0E+02");
  });

  it("spans at least four digits when the mantissa groups thousands", () => {
    assert.equal(written(12345, "0,0E+00"), "01E+04");
    assert.equal(written(0, "0,0E+00"), "0,000E+00");
    assert.equal(written(9999.6, "#,##0E+00"), "1E+04");
  });
});

describe("readNumberLayout declines", () => {
  it("a code without placeholders, a fraction, a fill, @ or a bracket", () => {
    ["", "x", "# ?/?", "*-0", "0@", "[h]0", "0]"].forEach((code) => assert.equal(readNumberLayout(code), null, code));
  });

  it("an exponent with no integer placeholder", () => {
    assert.equal(readNumberLayout(".00E+00"), null);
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

// Mantissas and the digits each spans: one per integer placeholder, at least four when grouped.
const EXPONENT_MANTISSAS: readonly { code: string; width: number }[] = [
  { code: "0", width: 1 },
  { code: "00", width: 2 },
  { code: "000", width: 3 },
  { code: "##0", width: 3 },
  { code: "#0", width: 2 },
  { code: "0,0", width: 4 },
  { code: "#,##0", width: 4 },
  { code: "00,000", width: 5 },
];
const EXPONENT_DECIMALS: readonly string[] = ["", ".", ".0", ".00", ".##"];
const pickIndex = (random: () => number, length: number): number => Math.floor(random() * length);

const baseSeed = Number(process.env["NUMBERLAYOUT_SEED"] ?? Date.now() % 1_000_000);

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

  it("exponent form of any mantissa reads back, its exponent a multiple of the mantissa's width", () => {
    Array.from({ length: 2000 }).forEach(() => {
      const mantissa = EXPONENT_MANTISSAS[pickIndex(random, EXPONENT_MANTISSAS.length)] ?? { code: "0", width: 1 };
      const code = `${mantissa.code}${EXPONENT_DECIMALS[pickIndex(random, EXPONENT_DECIMALS.length)] ?? ""}E+00`;
      const decimals = (code.split("E")[0]?.split(".")[1] ?? "").length;
      const value = random() < 0.1 ? 0 : (1 + random() * 9) * 10 ** (Math.floor(random() * 600) - 300);
      const text = written(value, code) ?? "";
      const context = `seed ${baseSeed}: ${value} ${code} → ${text}`;
      const [digits = "", exponentText = ""] = text.split("E");
      const [whole = "", fraction = ""] = digits.replaceAll(",", "").split(".");
      const exponent = Number(exponentText);
      assert.equal(Math.abs(exponent % mantissa.width), 0, context);
      assert.ok(Number(whole || "0") < 10 ** mantissa.width, context);
      if (value === 0) assert.ok(/^0+$/.test(whole) && exponent === 0, context);
      const tolerance = 0.5 * 10 ** (exponent - decimals) * (1 + 1e-9);
      assert.ok(Math.abs(Number(`${whole || "0"}.${fraction || "0"}`) * 10 ** exponent - value) <= tolerance, context);
      if (value !== 0) assert.equal(formatWithPattern(-value, code), `-${text}`, context);
    });
  });
});

const INTEGER_PLACEHOLDERS = ["0", "#", "?"];
const DECIMAL_PLACEHOLDERS = ["0", "#"];
const MAX_RUN = 4;
const MAX_TRAILING_COMMAS = 3;
const COMMA_CASES = 1000;
const SCALE_PER_COMMA = 1000;

describe(`commas read by position (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed + 1);
  const run = (choices: readonly string[], least: number): string =>
    Array.from({ length: least + pickIndex(random, MAX_RUN) }, () => choices[pickIndex(random, choices.length)] ?? "0").join("");
  // A section ending in a placeholder: integer placeholders, then perhaps a point and decimals.
  const section = (): string => `${run(INTEGER_PLACEHOLDERS, 2)}${random() < 0.5 ? `.${run(DECIMAL_PLACEHOLDERS, 1)}` : ""}`;

  it("scales by a thousand for each comma after the last placeholder, the pieces unchanged", () => {
    Array.from({ length: COMMA_CASES }).forEach(() => {
      const [code, commas] = [section(), 1 + pickIndex(random, MAX_TRAILING_COMMAS)];
      const [plain, scaled] = [readNumberLayout(code), readNumberLayout(`${code}${",".repeat(commas)}`)];
      assert.deepEqual(scaled?.pieces, plain?.pieces, `seed ${baseSeed}: ${code}`);
      assert.equal(scaled?.divisor, (plain?.divisor ?? 0) * SCALE_PER_COMMA ** commas, `seed ${baseSeed}: ${code}`);
    });
  });

  it("groups for a comma between integer placeholders, and writes one before them all as text", () => {
    Array.from({ length: COMMA_CASES }).forEach(() => {
      const code = section();
      const plain = readNumberLayout(code);
      const grouped = readNumberLayout(`${code.slice(0, 1)},${code.slice(1)}`);
      const leading = readNumberLayout(`,${code}`);
      assert.deepEqual([grouped?.grouping, grouped?.divisor, grouped?.pieces], [true, plain?.divisor, plain?.pieces], `seed ${baseSeed}: ${code}`);
      assert.deepEqual(leading?.pieces, [{ kind: "text", text: "," }, ...(plain?.pieces ?? [])], `seed ${baseSeed}: ${code}`);
      assert.deepEqual([leading?.grouping, leading?.divisor], [false, 1], `seed ${baseSeed}: ${code}`);
    });
  });
});
