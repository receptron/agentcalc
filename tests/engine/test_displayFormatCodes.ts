// A cell's display format with Excel's sections, colours, `_x`, `[$…]` and `;@` (#276): Excel's
// own built-in codes showed as the code itself (`[Red]0`) or with `;@` left on a date.
// The generated checks: a colour never changes what is shown, and a number code before `;@` is shown
// as TEXT writes it. Rerun with DISPLAYCODES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatNumber, isDateFormat } from "../../src/engine/formatter.ts";
import { formatCellForDisplay } from "../../src/engine/cellFormatting.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { seededRandom } from "./seededRandom.ts";

// What the display has always shown for a bracket neither reader reads.
const OLD_UNREAD_BRACKET_DISPLAY = "[d]12:00";

describe("formatNumber with Excel's codes", () => {
  it("shows a coloured number, the colour dropped", () => {
    assert.equal(formatNumber(5, "[Red]0"), "5");
    assert.equal(formatNumber(-5, "0;[Red]-0"), "-5");
    assert.equal(formatNumber(1234.5, "#,##0.00;[Red]-#,##0.00"), "1,234.50");
  });

  it("shows the accounting and currency codes with their sections", () => {
    assert.equal(formatNumber(-1234.5, "#,##0.00_);(#,##0.00)"), "(1,234.50)");
    assert.equal(formatNumber(1234.5, "#,##0.00_);[Red](#,##0.00)"), "1,234.50 ");
    assert.equal(formatNumber(-1234.5, '"$"#,##0.00_);[Red]("$"#,##0.00)'), "($1,234.50)");
    assert.equal(formatNumber(1234.5, "[$€-407] #,##0.00"), "€ 1,234.50");
    // The fill `*x` has no column width to repeat to here, so x is written once; TEXT writes nothing for it.
    assert.equal(formatNumber(1234.5, "_($* #,##0.00_)"), " $ 1,234.50 ");
    assert.equal(formatNumber(-1234.5, "_($* #,##0.00_);_($* (#,##0.00)"), " $ (1,234.50)");
  });

  it("shows a date without ;@ and without its locale", () => {
    assert.equal(formatNumber(43832, "yyyy-mm-dd;@"), "2020-01-02");
    assert.equal(formatNumber(43832, "m/d/yyyy;@"), "1/2/2020");
    assert.equal(formatNumber(43832, "[$-409]mmmm d, yyyy"), "January 2, 2020");
  });

  it("shows a negative number in a date section without its sign, as TEXT does", () => {
    assert.equal(formatNumber(-43832, "0;yyyy-mm-dd"), "2020-01-02");
    assert.equal(formatNumber(43832, "0;yyyy-mm-dd"), "43832");
  });

  it("reads a plain code as TEXT does, and keeps its own reading for a bracket neither reader reads", () => {
    assert.equal(formatNumber(0.5, "0%"), "50%");
    assert.equal(formatNumber(1234.5, "$#,##0.00"), "$1,234.50");
    assert.equal(formatNumber(1.5, "[d]h:mm"), OLD_UNREAD_BRACKET_DISPLAY);
  });
});

describe("isDateFormat", () => {
  it("reads no date part in a colour, a currency bracket or quoted text", () => {
    assert.equal(isDateFormat("[Red]0"), false);
    assert.equal(isDateFormat("0;[Red]-0"), false);
    assert.equal(isDateFormat('0 "days"'), false);
  });

  it("is true for a date code with its text section or locale", () => {
    assert.equal(isDateFormat("yyyy-mm-dd;@"), true);
    assert.equal(isDateFormat("[$-409]mmmm d, yyyy"), true);
    assert.equal(isDateFormat("[h]:mm:ss"), true);
  });
});

describe("a cell's display", () => {
  it("shows a formatted cell, and a formula reading it is no date", () => {
    assert.equal(formatCellForDisplay({ v: -5, f: "0;[Red]-0" }, -5, false, false), "-5");
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: 45000, f: "[Red]0" }, { v: "=A1+1" }]] }]);
    assert.deepEqual(sheet?.data[0], ["45000", 45001]);
  });
});

const baseSeed = Number(process.env["DISPLAYCODES_SEED"] ?? Date.now() % 1_000_000);
const NUMBER_PIECES = ["0", "#", ",", ".", "%", "$", " ", "(", ")", "-", "0.00", "#,##0"];
const ANY_PIECES = [...NUMBER_PIECES, "/", ":", "y", "m", "d", "h", "s", "AM/PM", ";", '"x"', "_)"];

describe(`colours and the text section (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const codeOf = (pieces: string[]): string =>
    Array.from({ length: 1 + Math.floor(random() * 6) }, () => pieces[Math.floor(random() * pieces.length)] ?? "").join("");
  const values = [0, 1234.5, -1234.5, 0.004, 43832.75];

  it("a colour never changes what is shown, and never makes a number code a date", () => {
    Array.from({ length: 1000 }).forEach(() => {
      const [code, number] = [codeOf(ANY_PIECES), codeOf(NUMBER_PIECES)];
      values.forEach((value) => assert.equal(formatNumber(value, `[Red]${code}`), formatNumber(value, `[Blue]${code}`), `seed ${baseSeed}: ${code}`));
      assert.equal(isDateFormat(`[Red]${number}`), false, `seed ${baseSeed}: ${number}`);
    });
  });

  it("a number code followed by ;@ is shown as TEXT writes it, when TEXT's reader reads it", () => {
    Array.from({ length: 1000 }).forEach(() => {
      const code = codeOf(NUMBER_PIECES);
      values.forEach((value) => {
        const text = formatWithPattern(value, code);
        if (text !== null) assert.equal(formatNumber(value, `${code};@`), text, `seed ${baseSeed}: ${value} ${code}`);
      });
    });
  });
});
