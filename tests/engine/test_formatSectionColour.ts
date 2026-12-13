import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { formatColourOf } from "../../src/engine/formatSectionColour.js";
import { formatWithPattern } from "../../src/engine/textFormat.js";
import { renderTextSection, splitFormatSections, splitTextSection } from "../../src/engine/formatSections.js";
import { pick, seededRandom } from "./seededRandom.js";

describe("formatColourOf", () => {
  it("draws a negative in the negative section's colour, as Excel does", () => {
    assert.equal(formatColourOf("#,##0;[Red]-#,##0", -5), "red");
    assert.equal(formatColourOf("#,##0;[Red]-#,##0", 5), null);
    assert.equal(formatColourOf("#,##0.00_);[Red](#,##0.00)", -1234.5), "red");
    assert.equal(formatColourOf("[Blue]0;[Red]0;[Green]0", 0), "green");
  });

  it("reads a colour written anywhere in the section, in any case, and the first of two brackets", () => {
    assert.equal(formatColourOf("0.00[BLUE]", 1), "blue");
    assert.equal(formatColourOf("[$-409][Magenta]0", 1), "magenta");
    assert.equal(formatColourOf("[Color10]0", 1), "color10");
    assert.equal(formatColourOf("[赤]0", 1), "red");
    assert.equal(formatColourOf("[Red][Blue]0", 1), "red");
  });

  it("follows the conditions a section is written with", () => {
    const format = "[Red][<0]0;[Blue][>100]0;[Green]0";
    assert.equal(formatColourOf(format, 500), "blue");
    assert.equal(formatColourOf(format, 50), "green");
  });

  it("takes text's colour from the text section only", () => {
    assert.equal(formatColourOf('0;0;0;[Red]"note: "@', "x"), "red");
    assert.equal(formatColourOf("[Blue]@", "x"), "blue");
    assert.equal(formatColourOf("[Blue]0", "x"), null);
    assert.equal(formatColourOf("[Blue]0;[Red]@", 1), "blue");
  });

  it("draws no colour for TRUE/FALSE, errors, blanks, empty text, or a value no section shows", () => {
    [true, false, null, undefined, "", Number.NaN, Number.POSITIVE_INFINITY, { code: "#N/A" }].forEach((value) =>
      assert.equal(formatColourOf("[Red]0;[Red]0;[Red]0;[Red]@", value), null, inspect(value)),
    );
    assert.equal(formatColourOf("[Red]0;0;0;0;0", 1), null);
    assert.equal(formatColourOf("0.00", -1), null);
    assert.equal(formatColourOf("", -1), null);
  });
});

const seed = Number(process.env["FORMAT_COLOUR_SEED"] ?? Date.now() % 1_000_000);
const CASES = 600;
const COLOURS = ["Red", "Blue", "Green", "Magenta", "Cyan", "Yellow", "Black", "White"];
const CONDITIONS = ["", "", "[<0]", "[>100]", "[>=5]", "[=0]", "[<>3]"];
const VALUES = [-200, -5, -0.4, 0, 0.4, 3, 5, 100, 101, 250];
// A literal letter per section, so the display itself says which section it used.
const MARKERS = ["P", "N", "Z", "T"];

describe(`generated formats: the colour is the one of the section the display uses (seed ${seed})`, () => {
  it("for numbers and text", () => {
    const random = seededRandom(seed);
    Array.from({ length: CASES }).forEach(() => {
      const count = 1 + Math.floor(random() * MARKERS.length);
      const colours = MARKERS.slice(0, count).map(() => (random() < 0.8 ? pick(random, COLOURS) : null));
      const sections = colours.map((colour, index) => {
        const body = index === 3 ? `"T"@` : `"${MARKERS[index]}"0`;
        const condition = index < 2 ? pick(random, CONDITIONS) : "";
        return `${colour === null ? "" : `[${colour}]`}${condition}${body}`;
      });
      const format = sections.join(";");
      const value: number | string = random() < 0.2 ? "x" : pick(random, VALUES);
      const shown = typeof value === "number" ? formatWithPattern(value, format) : textShown(format, value);
      const used = shown === null ? -1 : MARKERS.findIndex((marker) => shown.includes(marker));
      const expected = used === -1 ? null : (colours[used]?.toLowerCase() ?? null);
      assert.equal(formatColourOf(format, value), expected, `seed ${seed}: ${format} with ${value} shows ${shown}`);
    });
  });
});

/** What the display writes for text under `format`: through its text section, or as written without one. */
function textShown(format: string, text: string): string | null {
  const { textSection } = splitTextSection(splitFormatSections(format));
  return textSection === undefined ? null : renderTextSection(textSection, text);
}
