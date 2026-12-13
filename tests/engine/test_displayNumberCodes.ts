// A cell's display reads a number code the way TEXT does, as Excel does: the decimal places come
// from the placeholders after the point, none without one (`0%` shows 0.5 as 50%, not 50.00%).
// The generated check: for a plain code that is no date, the display is TEXT's answer, or the
// number's own digits when TEXT's reader declines the code. Rerun with DISPLAYNUMBERCODES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatNumber, isDateFormat } from "../../src/engine/formatter.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { decimalPlaces, readNumberLayout } from "../../src/engine/numberLayout.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const placesOf = (code: string): number | null => {
  const layout = readNumberLayout(code);
  return layout ? decimalPlaces(layout) : null;
};

describe("decimalPlaces", () => {
  it("is none for a code without a point", () => {
    ["0", "#", "#,##0", "0%", "#,##0%", "00000", "0E+00", "#,"].forEach((code) => assert.equal(placesOf(code), 0, code));
  });

  it("counts every placeholder after the point, whatever it is", () => {
    assert.equal(placesOf("0."), 0);
    assert.equal(placesOf("0.0%"), 1);
    assert.equal(placesOf("0.00"), 2);
    assert.equal(placesOf(".00"), 2);
    assert.equal(placesOf("0.0#?"), 3);
    assert.equal(placesOf("#,##0.00,,"), 2);
  });

  it("leaves the exponent's own digits out", () => {
    assert.equal(placesOf("0.00E+00"), 2);
    assert.equal(placesOf("0E+000"), 0);
  });
});

describe("formatNumber with a code that has no decimal point", () => {
  it("writes no decimals, as Excel does", () => {
    assert.equal(formatNumber(1.1098, "0%"), "111%");
    assert.equal(formatNumber(0.5, "0%"), "50%");
    assert.equal(formatNumber(1.1098, "0"), "1");
    assert.equal(formatNumber(1.1098, "#,##0%"), "111%");
    assert.equal(formatNumber(1234567.891, "#,##0"), "1,234,568");
  });

  it("still writes the decimals a code asks for", () => {
    assert.equal(formatNumber(1.1098, "0.0%"), "111.0%");
    assert.equal(formatNumber(1.1098, "0.##"), "1.11");
    assert.equal(formatNumber(0.5, "0.0#"), "0.5");
    assert.equal(formatNumber(1234.5678, "0.###"), "1234.568");
  });

  it("rounds half away from zero, from the number as written", () => {
    assert.equal(formatNumber(2.5, "0"), "3");
    assert.equal(formatNumber(-2.5, "0"), "-3");
    assert.equal(formatNumber(0.125, "0.00"), "0.13");
    assert.equal(formatNumber(-0.125, "0.00"), "-0.13");
    assert.equal(formatNumber(1.005, "0.00"), "1.01");
    assert.equal(formatNumber(0.005, "0%"), "1%");
  });

  it("writes a negative with its minus, one that rounds to zero included, as Excel shows -0", () => {
    assert.equal(formatNumber(-0.5, "0%"), "-50%");
    assert.equal(formatNumber(-1234.5, "#,##0"), "-1,235");
    assert.equal(formatNumber(-0.4, "0"), "-0");
    assert.equal(formatNumber(-0.001, "0.00"), "-0.00");
  });

  it("writes zero under each placeholder", () => {
    assert.equal(formatNumber(0, "0"), "0");
    assert.equal(formatNumber(0, "#"), "");
    assert.equal(formatNumber(0, "0%"), "0%");
    assert.equal(formatNumber(0, "0E+00"), "0E+00");
  });

  it("writes very large and very small numbers in full digits, not JavaScript's exponent form", () => {
    assert.equal(formatNumber(1e21, "#,##0"), "1,000,000,000,000,000,000,000");
    assert.equal(formatNumber(Number("123456789012345680000"), "0"), "123456789012346000000");
    assert.equal(formatNumber(1e-300, "0.00"), "0.00");
    assert.equal(formatNumber(Number.MIN_VALUE, "0"), "0");
  });
});

describe("formatNumber with a code that has no decimal point", () => {
  it("reads exponent form and scaling commas", () => {
    assert.equal(formatNumber(1.1098, "0E+00"), "1E+00");
    assert.equal(formatNumber(1234567, "0.00E+00"), "1.23E+06");
    assert.equal(formatNumber(1e-300, "0.00E+00"), "1.00E-300");
    assert.equal(formatNumber(1234567.891, "0.0,,"), "1.2");
  });

  it("shows nothing for an empty section", () => {
    assert.equal(formatNumber(-5, "0;;"), "");
    assert.equal(formatNumber(0, "0;;"), "");
    assert.equal(formatNumber(0, "0;-0;"), "");
    assert.equal(formatNumber(5, ";;;"), "");
  });

  it("writes fractions, sections, literals and colours as TEXT does", () => {
    assert.equal(formatNumber(1.1098, "# ?/?"), "1 1/9");
    assert.equal(formatNumber(0, '0;-0;"zero"'), "zero");
    assert.equal(formatNumber(0.5, "[Red]0%"), "50%");
    assert.equal(formatNumber(1.1098, '0 "kg"'), "1 kg");
  });

  it("shows the number's own digits for a code TEXT's reader declines, or a number it cannot write", () => {
    assert.equal(formatNumber(0.5, "%"), "0.5");
    assert.equal(formatNumber(Number.POSITIVE_INFINITY, "0"), "Infinity");
  });
});

describe("TO_TEXT of a cell whose code has no decimal point", () => {
  it("writes the cell as it shows", () => {
    const data = [
      [{ v: "=TO_TEXT(A2)" }, { v: "=TO_TEXT(B2)" }],
      [
        { v: 0.5, f: "0%" },
        { v: 1.1098, f: "0" },
      ],
    ];
    assert.deepEqual(new SpreadsheetEngine().calculate({ name: "S", data }).data[0], ["50%", "1"]);
  });
});

const baseSeed = Number(process.env["DISPLAYNUMBERCODES_SEED"] ?? Date.now() % 1_000_000);
const CODE_PIECES = ["0", "#", "?", ",", ".", "%", "$", " ", "-", "(", ")", "0.00", "#,##0", "E+", "E-", "00", "/"];
const CODES = 2000;
const CODE_PIECES_MAX = 5;
const VALUE_SPAN = 1e6;

describe(`a plain number code on display and in TEXT (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const codeOf = (): string => Array.from({ length: 1 + Math.floor(random() * CODE_PIECES_MAX) }, () => pick(random, CODE_PIECES)).join("");
  const valuesOf = (): number[] => [0, 0.5, -0.5, 2.5, 1.005, -1234.5678, 1e21, 1e-300, (random() - 0.5) * VALUE_SPAN, (random() - 0.5) / VALUE_SPAN];

  it("is written as TEXT writes it, or as the number's own digits when TEXT declines it", () => {
    Array.from({ length: CODES }).forEach(() => {
      const code = codeOf();
      if (isDateFormat(code)) return;
      valuesOf().forEach((value) => {
        assert.equal(formatNumber(value, code), formatWithPattern(value, code) ?? String(value), `seed ${baseSeed}: ${value} ${code}`);
      });
    });
  });
});
