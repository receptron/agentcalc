// A format's text section in the cell display, as TEXT writes it, and the sign of a negative number that rounds to zero,
// which the display keeps and TEXT drops. Rerun a generated case with TEXT_SECTION_DISPLAY_SEED=<seed>.
//
// Ground truth: Microsoft's "Review guidelines for customizing a number format" (the `@` of the text section is the
// text typed; without a text section text is unaffected), and Excel Tips' "Getting Rid of Negative Zero Amounts"
// (-0.000001325 with two decimals shows -0.00); for TEXT, the answers Excel saved in IronCalc's TEXT workbook
// (tests/engine/fixtures/text-rounded-zero-minus-excel.json: `TEXT(-1/3,"0")` is 0).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { formatCellForDisplay } from "../../src/engine/cellFormatting.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { shownText, textThroughFormat } from "../../src/engine/textSectionDisplay.ts";
import type { CellValue, SpreadsheetCell } from "../../src/engine/types.ts";
import { forTrials, pick } from "./seededRandom.ts";

/** The sheet's display values for cells `{ v, f }`, one row. */
function shown(cells: SpreadsheetCell[]): CellValue[] {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [cells] }]);
  return sheet?.data[0] ?? [];
}

describe("textThroughFormat and shownText", () => {
  it("writes text through the text section, its literals around each @", () => {
    assert.equal(textThroughFormat("abc", '@" x"'), "abc x");
    assert.equal(textThroughFormat("abc", '0;0;0;"t:"@'), "t:abc");
    assert.equal(textThroughFormat("abc", "@@"), "abcabc");
    assert.equal(textThroughFormat("abc", "yyyy-mm-dd;@"), "abc");
  });

  it("leaves text as it is under a code without a text section", () => {
    assert.equal(textThroughFormat("abc", "0.00"), "abc");
    assert.equal(textThroughFormat("abc", '"x"0'), "abc");
    assert.equal(textThroughFormat("abc", "General"), "abc");
  });

  it("reads the code as the display reads a number's: a fill once, full-width marks, colours, past four sections none", () => {
    assert.equal(shownText("abc", '@*-" x"'), "abc- x");
    assert.equal(shownText("abc", "＠\\x"), "abcx");
    assert.equal(shownText("abc", '[Red]@" x"'), "abc x");
    assert.equal(shownText("abc", "0;0;0;@;@"), "abc");
    assert.equal(shownText("abc", "0@"), "abc");
    assert.equal(shownText("abc", "@*あ"), "abc");
  });
});

describe("a text cell under its format", () => {
  it("shows through the text section as TEXT does, the issue's example", () => {
    assert.deepEqual(shown([{ v: "abc", f: '@" x"' }, { v: '=TEXT(A1,"@"" x""")' }]), ["abc x", "abc x"]);
  });

  it("shows a formula's text through it too, and leaves empty text and unformatted text alone", () => {
    assert.deepEqual(shown([{ v: '="ab"&"c"', f: '"<"@">"' }, { v: '=""', f: '@" x"' }, { v: "abc" }]), ["<abc>", "", "abc"]);
  });

  it("does not read a number in text as a number, as TEXT does", () => {
    assert.equal(formatCellForDisplay({ v: "12", f: "0.00" }, "12", false, false), "12");
  });
});

describe("the sign of a negative that rounds to zero", () => {
  it("is kept in the display, as Excel shows -0 and -0.00, and dropped by TEXT", () => {
    assert.equal(formatWithPattern(-0.4, "0"), "-0");
    assert.equal(formatWithPattern(-0.001, "0.00"), "-0.00");
    assert.equal(formatWithPattern(-0.004, "0%"), "-0%");
    assert.equal(formatWithPattern(-0.4, "$#,##0"), "-$0");
    assert.deepEqual(shown([{ v: -0.4, f: "0" }, { v: '=TEXT(A1,"0")' }]), ["-0", "0"]);
  });

  it("is not added where there is no negative: zero, minus zero, a negative section and a subnormal", () => {
    assert.equal(formatWithPattern(0.4, "0"), "0");
    assert.equal(formatWithPattern(-0, "0"), "0");
    assert.equal(formatWithPattern(-0.4, "0;(0)"), "(0)");
    assert.equal(formatWithPattern(-Number.MIN_VALUE, "0.000"), "0.000");
  });

  it("is kept by both where no zero digit is written either: an empty # and an overflowed scaling", () => {
    assert.deepEqual(shown([{ v: -0.4, f: "#" }, { v: '=TEXT(A1,"#")' }]), ["-", "-"]);
    assert.deepEqual(shown([{ v: -1e307, f: "0%" }, { v: '=TEXT(A1,"0%")' }]), ["-I%", "-I%"]);
  });
});

const SEED = Number(process.env["TEXT_SECTION_DISPLAY_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const TEXTS = ["abc", "x y", "-", "日本", 'a"b'];
const CODES = ['@" x"', '"<"@">"', "@", "0.00", '0;0;0;"t:"@', "@@", '[Blue]"("@")"', "General", "#,##0;-#,##0;0;@"];
const NUMBERS = [-0.4, -0.004, -1.5, 0, 0.4, -1e-9, 123.456];
const NUMBER_CODES = ["0", "0.00", "#,##0", "0%", "$#,##0.00", "0.0E+00", "# ?/?", "0;(0)", '0.0" kg"'];

const quoted = (format: string): string => `"${format.replaceAll('"', '""')}"`;

/** What TEXT writes where the display shows `displayed`: the same, less the minus of a number written as zeros only. */
const asTextWrites = (displayed: CellValue): CellValue =>
  typeof displayed === "string" && !/[1-9]/.test(displayed) && displayed.includes("0") ? displayed.replace(/^-/, "") : displayed;

describe(`the cell display agrees with TEXT, a rounded zero's minus aside (seed ${SEED})`, () => {
  it("for text and numbers under generated codes", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [text, code] = [pick(random, TEXTS), pick(random, CODES)];
      const [number, numberCode] = [pick(random, NUMBERS), pick(random, NUMBER_CODES)];
      const row = shown([
        { v: text, f: code },
        { v: `=TEXT(${quoted(text)},${quoted(code)})` },
        { v: number, f: numberCode },
        { v: `=TEXT(${number},${quoted(numberCode)})` },
      ]);
      assert.equal(row[0], row[1], `seed ${SEED}: ${text} under ${code}`);
      assert.equal(row[3], asTextWrites(row[2] ?? null), `seed ${SEED}: ${number} under ${numberCode}`);
    });
  });
});
