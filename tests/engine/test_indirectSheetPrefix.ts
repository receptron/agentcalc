// INDIRECT's text whose sheet part is no sheet name (`Jan:Feb!A1`, `A1:Jan!A2`) is #REF!, as Microsoft's
// page says for text that is no reference; it answered #ERROR! (#524). Rerun the generated check with
// INDIRECT_PREFIX_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isWrittenSheetPrefix } from "../../src/engine/sheetReference.ts";
import { withSheetNamedOnceInR1C1 } from "../../src/engine/sheetRangeEnds.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const column = (name: string, values: (string | number)[]): SheetData => ({ name, data: values.map((v) => [{ v }]) });
const BOOK = [column("Jan", [1, 2]), column("Feb", [10, 20]), column("My S", [100, 200])];

/** What each formula answers in a sheet after the book, one a row. */
function answers(formulas: readonly string[]): CellValue[] {
  const out = new SpreadsheetEngine().calculateWorkbook([...BOOK, column("Out", [...formulas])]);
  return (out.at(-1)?.data ?? []).map((row) => row[0] ?? "");
}

const quotedForFormula = (text: string): string => `"${text.replaceAll('"', '""')}"`;

describe("isWrittenSheetPrefix", () => {
  it("is no sheet, a quoted name or a name written without quotes, each with its `!`", () => {
    ["", "Jan!", "'My S'!", "'It''s'!", "基準!", "Sheet_1.x!", "'Jan:Feb'!"].forEach((prefix) => assert.equal(isWrittenSheetPrefix(prefix), true, prefix));
  });

  it("is not a span of sheets, a reference, a space, an empty name or a name starting with a digit", () => {
    ["Jan:Feb!", "A1:Jan!", "Jan!A1 Jan!", "!", "Jan !", "1x!", "'Jan'", "Jan", "'It's'!"].forEach((prefix) =>
      assert.equal(isWrittenSheetPrefix(prefix), false, prefix),
    );
  });
});

describe("INDIRECT of text whose sheet part is no sheet name", () => {
  it("is #REF!, an error ERROR.TYPE reads", () => {
    const texts = ["Jan:Feb!A1", "A1:Jan!A2", "Jan!A1 Jan!A2", "!A1"];
    assert.deepEqual(
      answers(texts.map((text) => `=INDIRECT(${quotedForFormula(text)})`)),
      texts.map(() => "#REF!"),
    );
    assert.deepEqual(
      answers(texts.map((text) => `=ERROR.TYPE(INDIRECT(${quotedForFormula(text)}))`)),
      texts.map(() => 4),
    );
  });

  it("is #REF! for a name with a space written without quotes, and for whole columns on a sheet that does not exist", () => {
    assert.deepEqual(answers(['=INDIRECT("My S!A1")', '=INDIRECT("Nope!A:A")&""', '=INDIRECT("Nope!1:2")&""', "=INDIRECT(\"'My S'!A1\")"]), [
      "#REF!",
      "#REF!",
      "#REF!",
      100,
    ]);
  });

  it("still reads a range naming its sheet at both ends, as the range written does", () => {
    assert.deepEqual(answers(['=SUM(INDIRECT("Jan!A1:Jan!A2"))', '=SUM(INDIRECT("Jan!A1:jan!A2"))', "=SUM(INDIRECT(\"'My S'!A1:'My S'!A2\"))"]), [3, 3, 300]);
    assert.deepEqual(answers(['=SUM(INDIRECT("Jan!A:Jan!A"))', '=SUM(INDIRECT("Jan!A1:Feb!A2"))']), [3, "#REF!"]);
  });
});

describe("R1C1 text naming its sheet at both ends", () => {
  it("is written with the sheet once, #REF! for two sheets, other text as written", () => {
    assert.equal(withSheetNamedOnceInR1C1("Jan!R1C1:Jan!R2C1"), "Jan!R1C1:R2C1");
    assert.equal(withSheetNamedOnceInR1C1("'My S'!R1:'my s'!R[2]"), "'My S'!R1:R[2]");
    assert.equal(withSheetNamedOnceInR1C1("Jan!C1:Feb!C2"), "#REF!");
    ["Jan!R1C1:R2C1", "R1C1", "Jan!A1:Jan!A2", "Jan!R1C1:Jan!R2C1:Jan!R3C1"].forEach((text) => assert.equal(withSheetNamedOnceInR1C1(text), text, text));
  });

  it("reads through INDIRECT as the range written with the sheet once", () => {
    assert.deepEqual(
      answers([
        '=SUM(INDIRECT("Jan!R1C1:Jan!R2C1",FALSE))',
        '=SUM(INDIRECT("Jan!R1:jan!R2",FALSE))',
        '=SUM(INDIRECT("Jan!R1C1:Feb!R2C1",FALSE))',
        '=SUM(INDIRECT("Jan:Feb!R1C1",FALSE))',
      ]),
      [3, 3, "#REF!", "#REF!"],
    );
  });
});

const SHEET_PARTS = ["", "Jan!", "jan!", "'Jan'!", "'My S'!", "Nope!", "Jan:Feb!", "!", "A1:Jan!", "'Jan:Feb'!", "Jan !", "1x!", "Jan!A1:"];
const BODIES = ["A1", "A1:A2", "A:A", "1:2", "$A$1", "A1:Jan!A2", "XFE1", "A0", "B1:A2"];
const baseSeed = Number(process.env.INDIRECT_PREFIX_SEED ?? Date.now() % 1_000_000);
const TEXTS = 200;

describe(`INDIRECT over generated texts (seed ${baseSeed})`, () => {
  it("never answers #ERROR!, and answers as the reference written whenever the text is one on a sheet of the book", () => {
    const random = seededRandom(baseSeed);
    const texts = Array.from({ length: TEXTS }, () => `${pick(random, SHEET_PARTS)}${pick(random, BODIES)}`);
    const throughIndirect = answers(texts.map((text) => `=SUM(INDIRECT(${quotedForFormula(text)}))`));
    // A quoted span of sheets (`'Jan:Feb'!A1`) is a reference across sheets written, and INDIRECT follows none.
    const onBookSheet = (text: string): boolean => {
      const prefix = text.slice(0, text.lastIndexOf("!") + 1);
      const body = text.slice(prefix.length);
      return prefix !== "" && isWrittenSheetPrefix(prefix) && !prefix.includes(":") && body.split(":").length <= 2;
    };
    const written = answers(texts.map((text) => (onBookSheet(text) ? `=SUM(${text})` : "=0")));
    texts.forEach((text, index) => {
      const answer = throughIndirect[index];
      assert.notEqual(answer, "#ERROR!", `seed ${baseSeed}: ${text}`);
      if (onBookSheet(text) && typeof written[index] === "number") assert.equal(answer, written[index], `seed ${baseSeed}: ${text}`);
      if (typeof answer !== "number") assert.equal(answer, "#REF!", `seed ${baseSeed}: ${text}`);
    });
  });
});
