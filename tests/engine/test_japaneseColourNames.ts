// ja-JP's colour names in number formats (`[赤]`, `[水色]`, `[色12]`) are colours: a code holding one
// answers as the same code with its English counterpart, in TEXT, the cell display, CELL("format") and
// CELL("color"). Checked on examples, on generated codes and values, and against Excel's recorded answers
// (tests/engine/fixtures/japanese-colour-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { colourOf, isColourName, JAPANESE_COLOURS } from "../../src/engine/formatColour.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { rowAt } from "./cellAccess.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = 20261207;
const GENERATED_CODES = 300;
const MOST_SECTIONS = 4;
const PALETTE_SIZE = 56;
const SECOND_COLOUR_CHANCE = 0.2;
const COLOUR_CHANCE = 0.7;
const VALUES = [-1234.5, 1234.5678, 0, -0.25, 1 / 3, 45000.5, 1e20, -1e-7];

const ENGLISH_OF_JAPANESE = Object.entries(JAPANESE_COLOURS);
// What may follow a Japanese colour character: Excel reads the bracket from its first one (`[水色]`).
const JAPANESE_TAILS = ["", "色", "い"];
const OTHER_BRACKETS = ["", "", "[DBNum1]", "[>=100]", "[<0]", "[$¥-411]", "[h]"];
const CORES = ["G/標準", "General", "0", "0.00", "#,##0", "0%", "0.0E+00", "# ?/?", "yyyy-mm-dd", "h:mm", "@", '"x"', "(0)", "$0.00", ""];

interface ColourPair {
  english: string;
  japanese: string;
}

/** One colour, written once in English and once in Japanese, in any letter case and with any tail. */
function colourPair(random: Random): ColourPair {
  if (random() < 0.3) {
    const index = 1 + Math.floor(random() * PALETTE_SIZE);
    return { english: `[${pick(random, ["Color", "COLOR", "color"])}${index}]`, japanese: `[色${index}]` };
  }
  const [character, english] = pick(random, ENGLISH_OF_JAPANESE);
  const cased = random() < 0.5 ? english : english.toUpperCase();
  return { english: `[${cased}]`, japanese: `[${character}${pick(random, JAPANESE_TAILS)}]` };
}

/** Codes of one to four sections, most with one or two colours, written both ways. */
function generatedCodes(): ColourPair[] {
  const random = seededRandom(SEED);
  const section = (): ColourPair => {
    const colours = random() < COLOUR_CHANCE ? [colourPair(random), ...(random() < SECOND_COLOUR_CHANCE ? [colourPair(random)] : [])] : [];
    const rest = `${pick(random, OTHER_BRACKETS)}${pick(random, CORES)}`;
    return { english: `${colours.map((c) => c.english).join("")}${rest}`, japanese: `${colours.map((c) => c.japanese).join("")}${rest}` };
  };
  return Array.from({ length: GENERATED_CODES }, () => {
    const sections = Array.from({ length: 1 + Math.floor(random() * MOST_SECTIONS) }, section);
    return { english: sections.map((s) => s.english).join(";"), japanese: sections.map((s) => s.japanese).join(";") };
  });
}

const quoted = (text: string): string => `"${text.replaceAll('"', '""')}"`;

/** A cell holding `value` under `code`, as displayed, beside TEXT(value, code), CELL("format") and CELL("color"). */
function readings(value: number, code: string): CellValue[] {
  const row = [{ v: value, f: code }, { v: `=TEXT(A1,${quoted(code)})` }, { v: '=CELL("format",A1)' }, { v: '=CELL("color",A1)' }];
  return rowAt(new SpreadsheetEngine().calculate({ name: "S", data: [row] }).data, 0);
}

describe("colourOf", () => {
  it("names the English colours in any letter case, and the palette within it", () => {
    assert.equal(colourOf("Red"), "red");
    assert.equal(colourOf("MAGENTA"), "magenta");
    assert.equal(colourOf("Color1"), "color1");
    assert.equal(colourOf("COLOR56"), "color56");
  });

  it("names a Japanese colour by the bracket's first character, and 色n as the palette entry", () => {
    ENGLISH_OF_JAPANESE.forEach(([character, english]) => assert.equal(colourOf(character), english, character));
    assert.equal(colourOf("水色"), "cyan");
    assert.equal(colourOf("赤い"), "red");
    assert.equal(colourOf("色12"), "color12");
  });

  it("is null for anything else", () => {
    ["", "Rot", "Purple", "Redd", " Red", "Color0", "Color57", "色0", "色57", "色", "色a", "茶", "DBNum1", "$-411", "h", ">=1", "ｒｅｄ"].forEach((content) =>
      assert.equal(colourOf(content), null, content),
    );
    assert.equal(isColourName("Rot"), false);
    assert.equal(isColourName("赤"), true);
  });
});

describe("Japanese colours in TEXT, the display and CELL", () => {
  it("read as their English counterparts", () => {
    assert.deepEqual(readings(-1234.5, "[赤]G/標準;[青]G/標準"), ["1234.5", "1234.5", "G-", 1]);
    assert.deepEqual(readings(1 / 3, "[赤]G/標準;[青]G/標準"), ["0.333333333", "0.333333333", "G-", 1]);
    assert.deepEqual(readings(-5, "0;[赤]0"), ["5", "5", "F0-", 1]);
    assert.deepEqual(readings(5, "[水色]0.00"), ["5.00", "5.00", "F2", 0]);
    assert.deepEqual(readings(45000, "[緑]yyyy-mm-dd"), ["2023-03-15", "2023-03-15", "D4", 0]);
  });

  it("refuse a palette number outside the palette, and two colours in one section", () => {
    assert.equal(readings(5, "[色57]0.00")[1], "#VALUE!");
    assert.equal(readings(5, "[赤][青]0.00")[1], "#VALUE!");
    assert.equal(readings(-5, "0;[Color57]0")[3], 0);
  });
});

describe("generated codes: a Japanese colour answers as its English counterpart", () => {
  it("in TEXT, the cell display, CELL(format) and CELL(color)", () => {
    generatedCodes().forEach(({ english, japanese }) =>
      VALUES.forEach((value) => assert.deepEqual(readings(value, japanese), readings(value, english), `${value} under ${japanese} (seed ${SEED})`)),
    );
  });
});

describe("Excel's recorded Japanese colour cases", () => {
  recordedCases("japanese-colour-excel.json").forEach((recorded) => {
    it(`${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
