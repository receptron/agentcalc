// Recorded answers in fixtures/text-separators-excel.json, and generated checks of three readings of a
// number format: a comma among the decimals is dropped, a decimal zero at or after the last digit that
// is not zero writes nothing under `#` (a space under `?`) wherever it stands, and grouping across text
// between integer placeholders writes what the adjacent placeholders write, the text kept in place.
// Rerun with NUMBERLAYOUT_SEPARATORS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readNumberLayout, writeNumberLayout } from "../../src/engine/numberLayout.ts";
import { fixedText } from "../../src/engine/numberText.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["NUMBERLAYOUT_SEPARATORS_SEED"] ?? Date.now() % 100000);
const CASES = 2000;
const PLACEHOLDERS = ["0", "#", "?"];
const MAX_RUN = 5;
// One letter no placeholder writes, so taking it out of the text leaves what the placeholders wrote.
const LITERAL = "x";

const written = (value: number, code: string): string | null => {
  const layout = readNumberLayout(code);
  return layout ? writeNumberLayout(layout, value) : null;
};
const below = (random: Random, limit: number): number => Math.floor(random() * limit);
const run = (random: Random, least: number): string => Array.from({ length: least + below(random, MAX_RUN) }, () => pick(random, PLACEHOLDERS)).join("");
const value = (random: Random): number => pick(random, [below(random, 10 ** below(random, 9)), random() * 10 ** below(random, 7), 0.5, 1.05, 0]);
const insertAt = (text: string, index: number, inserted: string): string => `${text.slice(0, index)}${inserted}${text.slice(index)}`;

const missing = (placeholder: string): string => (placeholder === "?" ? " " : "");

/** The decimal text the rule asks for: the digit under `0`, else the digit up to the last one that is not zero. */
function expectedDecimals(placeholders: string, number: number): string {
  const text = fixedText(number, placeholders.length, true);
  assert.ok(typeof text === "string", `fixedText(${number}, ${placeholders.length}) is text`);
  const fraction = text.split(".")[1] ?? "";
  const lastSignificant = Array.from(fraction).findLastIndex((digit) => digit !== "0");
  return Array.from(placeholders, (placeholder, index) =>
    placeholder === "0" || index <= lastSignificant ? (fraction[index] ?? "") : missing(placeholder),
  ).join("");
}

describe("TEXT with another locale's separators, against Excel's recorded answers", () => {
  recordedCases("text-separators-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe(`number layout separators, generated (seed ${SEED})`, () => {
  it("writes a code with commas among its decimals as the code without them", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const [whole, decimals, number] = [run(random, 1), run(random, 2), value(random)];
      const withCommas = insertAt(decimals, 1 + below(random, decimals.length - 1), ",".repeat(1 + below(random, 2)));
      assert.equal(written(number, `${whole}.${withCommas}`), written(number, `${whole}.${decimals}`), `${whole}.${withCommas} ${number}`);
    });
  });

  it("writes each decimal placeholder by the last digit that is not zero", () => {
    const random = seededRandom(SEED + 1);
    Array.from({ length: CASES }).forEach(() => {
      const [decimals, number] = [run(random, 1), value(random)];
      const text = written(number, `0.${decimals}`) ?? "";
      assert.equal(text.slice(text.indexOf(".") + 1), expectedDecimals(decimals, number), `0.${decimals} ${number}`);
    });
  });

  it("groups across text as the adjacent placeholders group, the text in place", () => {
    const random = seededRandom(SEED + 2);
    Array.from({ length: CASES }).forEach(() => {
      const [integer, number] = [run(random, 3), Math.round(value(random))];
      const grouped = insertAt(integer, 1 + below(random, integer.length - 1), ",");
      const gap = 1 + below(random, integer.length - 1);
      const acrossText = insertAt(grouped, grouped.indexOf(",") < gap ? gap + 1 : gap, LITERAL);
      assert.equal(written(number, acrossText)?.replace(LITERAL, ""), written(number, grouped), `${acrossText} ${number}`);
    });
  });
});
