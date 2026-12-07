// TEXT and the General display of a subnormal number: a positive one below 2^-1026 is 0, any other has
// no digits (subnormalText.ts). Checked on the pure rule, on generated doubles through TEXT's code reader,
// and against Excel's recorded answers (tests/engine/fixtures/subnormal-text-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatReadValue, writesNoDigits } from "../../src/engine/subnormalText.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { generalDisplayText } from "../../src/engine/generalDisplayText.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const ZERO_BELOW = 2 ** -1026;
const ULP = Number.MIN_VALUE;
const SEED = 20261207;
const GENERATED = 400;
const SUBNORMAL_HIGH_WORDS = 2 ** 20;
const LOW_WORDS = 2 ** 32;
const LCG_MULTIPLIER = 1664525;
const LCG_INCREMENT = 1013904223;
const BOUNDARY_STEPS = 8;

/** A seeded generator of doubles in [0, 1). */
function seededRandom(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    return state.value / LOW_WORDS;
  };
}

/** A positive subnormal from its two 32-bit words (the exponent bits 0). */
function subnormalFromWords(high: number, low: number): number {
  const view = new DataView(new ArrayBuffer(Float64Array.BYTES_PER_ELEMENT));
  view.setUint32(0, high);
  view.setUint32(Uint32Array.BYTES_PER_ELEMENT, low);
  return view.getFloat64(0);
}

/** Positive subnormals: random ones, and ones a few steps either side of 2^-1026 and below 2^-1022. */
function generatedSubnormals(): number[] {
  const random = seededRandom(SEED);
  const drawn = Array.from({ length: GENERATED }, () => subnormalFromWords(Math.floor(random() * SUBNORMAL_HIGH_WORDS), Math.floor(random() * LOW_WORDS)));
  const steps = Array.from({ length: BOUNDARY_STEPS }, (_, index) => index + 1);
  const boundaries = steps.flatMap((step) => [ZERO_BELOW + step * ULP, ZERO_BELOW - step * ULP, SMALLEST_NORMAL - step * ULP, step * ULP]);
  return [...drawn, ...boundaries, ZERO_BELOW, Math.exp(-720)].filter((value) => value > 0);
}

const EXPONENT_CODES = ["0.00E+00", "0E+0", "0.0e-0", "##0.00E+00", "#,##0.00E+00", "000.0E+00", "#E+0"];
const FRACTION_CODES = ["# ?/?", "# ??/??", "?/8", "0 1/8"];
const PLAIN_CODES = ["0", "0.000", "0%", "#,##0.00", "$#,##0.00", "#"];
const SECTION_CODES = ['0;(0);"z"', '[<0]"n";[>0]"p";"z"', '[>0]"p";"z"', '[=0]"z";0'];
const GENERAL_CODES = ["General", "General;General", "@"];
const ALL_CODES = [...EXPONENT_CODES, ...FRACTION_CODES, ...PLAIN_CODES, ...SECTION_CODES, ...GENERAL_CODES];

const integerPlaceholders = (code: string): number => (code.split(/[Ee]/)[0]?.split(".")[0] ?? "").replace(/[^0#?]/g, "").length;

/** Exponent form with no digits: every integer placeholder 0 and the exponent minus their count. */
const isDigitlessExponent = (text: string, code: string): boolean => {
  const match = /^([0,]+)(?:\.0*)?[Ee]-(\d+)$/.exec(text);
  return match !== null && Number(match[2]) === integerPlaceholders(code) && (match[1] ?? "").replaceAll(",", "").length === integerPlaceholders(code);
};

describe("formatReadValue", () => {
  it("is 0 for a positive number below 2^-1026", () => {
    [ULP, Math.exp(-720), ZERO_BELOW - ULP].forEach((value) => assert.equal(formatReadValue(value), 0, String(value)));
  });

  it("keeps 2^-1026, everything above it and every negative number", () => {
    [ZERO_BELOW, ZERO_BELOW + ULP, SMALLEST_NORMAL, 1, -ULP, -Math.exp(-720), -1, 0].forEach((value) =>
      assert.equal(formatReadValue(value), value, String(value)),
    );
  });
});

describe("writesNoDigits", () => {
  it("holds for a magnitude above 0 and below the smallest normal number", () => {
    [ULP, ZERO_BELOW, SMALLEST_NORMAL - ULP].forEach((value) => assert.ok(writesNoDigits(value), String(value)));
  });

  it("does not hold for 0 or a normal number", () => {
    [0, SMALLEST_NORMAL, 1e-300, 1].forEach((value) => assert.ok(!writesNoDigits(value), String(value)));
  });
});

describe("TEXT of a generated subnormal", () => {
  const values = generatedSubnormals();

  it("writes a positive one below 2^-1026 as it writes 0, under every code", () => {
    values
      .filter((value) => value < ZERO_BELOW)
      .forEach((value) => ALL_CODES.forEach((code) => assert.equal(formatWithPattern(value, code), formatWithPattern(0, code), `${value} ${code}`)));
  });

  it("writes exponent form with no digits, the minus kept, for any other", () => {
    const shown = values.filter((value) => value >= ZERO_BELOW);
    [...shown, ...values.map((value) => -value)].forEach((value) =>
      EXPONENT_CODES.forEach((code) => {
        const text = formatWithPattern(value, code) ?? "";
        const unsigned = value < 0 ? text.replace(/^-/, "") : text;
        assert.ok(isDigitlessExponent(unsigned, code) && text.startsWith("-") === value < 0, `${value} ${code}: ${text}`);
      }),
    );
  });

  it("keeps the minus of a negative one in a fraction, and writes plain codes and General as for 0", () => {
    values.forEach((value) => {
      FRACTION_CODES.forEach((code) => assert.equal(formatWithPattern(-value, code), `-${formatWithPattern(0, code) ?? ""}`, `${value} ${code}`));
      [...PLAIN_CODES, ...GENERAL_CODES].forEach((code) => {
        assert.equal(formatWithPattern(-value, code), formatWithPattern(0, code), `${-value} ${code}`);
        assert.equal(formatWithPattern(value, code), formatWithPattern(0, code), `${value} ${code}`);
      });
    });
  });

  it("chooses the negative section or condition for a negative one, the positive for one from 2^-1026", () => {
    values.forEach((value) => {
      assert.equal(formatWithPattern(-value, '0;(0);"z"'), "(0)", String(value));
      assert.equal(formatWithPattern(-value, '[<0]"n";[>0]"p";"z"'), "n", String(value));
      assert.equal(formatWithPattern(value, '[<0]"n";[>0]"p";"z"'), value < ZERO_BELOW ? "z" : "p", String(value));
    });
  });

  it("shows 0 in the General display, either sign", () => {
    values.forEach((value) => [value, -value].forEach((signed) => assert.equal(generalDisplayText(signed), "0", String(signed))));
  });
});

describe("a normal number near the bottom of the range", () => {
  it("keeps its digits in exponent form and its sign under plain codes", () => {
    assert.equal(formatWithPattern(SMALLEST_NORMAL, "0.00E+00"), "2.23E-308");
    assert.equal(formatWithPattern(-SMALLEST_NORMAL, "0.00E+00"), "-2.23E-308");
    assert.equal(formatWithPattern(1e-300, "##0.00E+00"), "1.00E-300");
    assert.equal(generalDisplayText(-SMALLEST_NORMAL), "-2.2251E-308");
  });

  it("writes the digits under a multi-digit mantissa, its zeros padding", () => {
    assert.equal(formatWithPattern(SMALLEST_NORMAL, "000.0E+00"), "022.3E-309");
    assert.equal(formatWithPattern(5, "000.0E+00"), "005.0E+00");
  });

  it("writes a subnormal that a percent scales back to normal with its digits", () => {
    assert.equal(formatWithPattern(2 ** -1024, "0.00E+00%"), "5.56E-307%");
  });
});

describe("a negative number under conditions", () => {
  it("writes a literal-only section and declines a section that writes a number", () => {
    assert.equal(formatWithPattern(-5, '[<0]"n";"p"'), "n");
    assert.equal(formatWithPattern(-5, '[>0]"p";"z"'), "z");
    assert.equal(formatWithPattern(-5, "[<0]0;0"), null);
  });
});

describe("TEXT of a subnormal, against Excel's recorded answers", () => {
  recordedCases("subnormal-text-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
