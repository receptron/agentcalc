// The fill `*x` in a format code (#279): x repeated to fill the column. TEXT's answer has no column,
// so x is written once, where the code was declined and TEXT fell back to the bare number. The cell
// display, which has no width either, writes it the same way.
// The generated check: a code with `*x` answers as the same code with `\x`. Rerun with FILL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { formatNumber } from "../../src/engine/formatter.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ACCOUNTING = '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)';

const textOf = (value: number | string, code: string): unknown => {
  const written = typeof value === "number" ? String(value) : `"${value}"`;
  return formulaValue(`=TEXT(${written},"${code.replaceAll('"', '""')}")`);
};

describe("the fill in TEXT", () => {
  it("writes the fill character once in Excel's accounting format, every section", () => {
    assert.equal(textOf(1234.5, ACCOUNTING), " $ 1,234.50 ");
    assert.equal(textOf(-1234.5, ACCOUNTING), " $ (1,234.50)");
    assert.equal(textOf(0, ACCOUNTING), " $ -   ");
    assert.equal(textOf("ab", ACCOUNTING), " ab ");
  });

  it("writes it once before, after and inside a number, a date and a text section", () => {
    assert.equal(textOf(1234.5, "$* #,##0.00"), "$ 1,234.50");
    assert.equal(textOf(12, "0*-"), "12-");
    assert.equal(textOf(12, "*x0"), "x12");
    assert.equal(textOf(43832, "yyyy*-mm"), "2020-01");
    assert.equal(textOf("ab", "@*."), "ab.");
  });

  it("reads a quoted or escaped asterisk as the asterisk, and a fill of a code character as that character", () => {
    assert.equal(textOf(12, '"*"0'), "*12");
    assert.equal(textOf(12, "\\*0"), "*12");
    assert.equal(textOf(12, "*00"), "012");
    assert.equal(textOf(12, "**0"), "*12");
  });

  it("writes nothing for an asterisk that ends the code or its section", () => {
    assert.equal(formatWithPattern(1.5, "0.0*"), "1.5");
    assert.equal(textOf(12, "0*;0"), "12");
    assert.equal(textOf(-12, "0*;(0)"), "(12)");
    assert.equal(textOf(12, "*;"), "");
    assert.equal(formatNumber(12, "0*;0"), "12");
  });
});

describe("the fill in the cell display", () => {
  it("is written once, as TEXT writes it", () => {
    assert.equal(formatNumber(1234.5, ACCOUNTING), " $ 1,234.50 ");
    assert.equal(formatNumber(-1234.5, ACCOUNTING), " $ (1,234.50)");
    assert.equal(formatNumber(43832, "yyyy*-mm"), "2020-01");
  });
});

const baseSeed = Number(process.env.FILL_SEED ?? Date.now() % 1_000_000);
const CORES = ["0", "0.00", "#,##0", "#,##0.00", "0%", "0.0E+00", "# ?/?", "yyyy-mm-dd", "h:mm", "@"];
const FILLS = ["-", ".", " ", "x", "=", "0", "#"];
const VALUES = [0, 1.5, -2.25, 1234.5, 43832.75, "ab"];

interface Placement {
  before: boolean;
  inSecondSection: boolean;
}

/** A code built around `core` with `mark` before or after it, in its first or a second section. */
function codeAround(core: string, mark: string, { before, inSecondSection }: Placement): string {
  const placed = before ? `${mark}${core}` : `${core}${mark}`;
  return inSecondSection ? `${core};${placed}` : placed;
}

describe(`generated fills (seed ${baseSeed})`, () => {
  it("answer as the same code with the character escaped, in TEXT and the cell display", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const core = CORES[Math.floor(random() * CORES.length)] ?? "0";
      const fill = FILLS[Math.floor(random() * FILLS.length)] ?? "-";
      const placement = { before: random() < 0.5, inSecondSection: random() < 0.5 };
      const filled = codeAround(core, `*${fill}`, placement);
      const escaped = codeAround(core, `\\${fill}`, placement);
      const value = VALUES[Math.floor(random() * VALUES.length)] ?? 0;
      const label = `seed ${baseSeed}: ${JSON.stringify(filled)} ${value}`;
      assert.equal(textOf(value, filled), textOf(value, escaped), label);
      if (typeof value === "number") assert.equal(formatNumber(value, filled), formatNumber(value, escaped), label);
    });
  });
});
