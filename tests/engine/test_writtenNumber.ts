// A number written as text reads as one number everywhere: in formulas, in the calculated grid, and
// shown as it was written. A code (007, a 20-digit ID) is text everywhere.
// Rerun the generated part with WRITTEN_NUMBER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isCodeText } from "../../src/engine/codeText.ts";
import { writtenNumber } from "../../src/engine/writtenNumber.ts";
import "../../src/engine/functions/index.ts";
import { calculateSheet, normalizeData } from "../../src/engine/calculator.ts";
import type { CalculatedSheet, SheetData } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("isCodeText", () => {
  it("is a code when a leading zero or more than 15 digits would be lost as a number", () => {
    ["007", "01234", " 007 ", "-007", "+01", "$01", "12345678901234567890", "9007199254740993"].forEach((text) => assert.equal(isCodeText(text), true, text));
  });

  it("is no code for a number that keeps every digit, or for text that is no number", () => {
    ["0", "-0", "7", "15", "0.5", "123456789012345", "1,200", "25%", "", "abc", "0x1F", "1e3"].forEach((text) => assert.equal(isCodeText(text), false, text));
  });
});

describe("writtenNumber", () => {
  it("reads each shape with the format that writes it back", () => {
    const cases: [string, number, string | null][] = [
      ["15", 15, null],
      ["-3.25", -3.25, null],
      ["1,200", 1200, "#,##0"],
      ["1,200.00", 1200, "#,##0.00"],
      ["25%", 0.25, "0%"],
      ["12.5%", 0.125, "0.0%"],
      ["$1,000", 1000, "$#,##0"],
      ["$1,234.50", 1234.5, "$#,##0.00"],
      ["1.50", 1.5, "0.00"],
    ];
    cases.forEach(([text, value, format]) => assert.deepEqual(writtenNumber(text), { value, format }, text));
  });

  it("shows in General what no format of its shape writes back", () => {
    ["1e3", "+4", " 42 ", ".5", "-0"].forEach((text) => assert.equal(writtenNumber(text)?.format, null, text));
    assert.equal(writtenNumber("1e3")?.value, 1000);
  });

  it("is null for codes, empty text and text that is no number", () => {
    ["", "   ", "007", "12345678901234567890", "abc", "x, y", "2025-01-03", "TRUE", "N/A", "1,2"].forEach((text) =>
      assert.equal(writtenNumber(text), null, text),
    );
  });
});

const baseSeed = Number(process.env["WRITTEN_NUMBER_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CELLS = 400;
const WRITTEN = [
  "15",
  "1,200",
  "25%",
  "12.5%",
  "$1,000",
  "-$5",
  "$1,234.50",
  "15.0",
  "1e3",
  "-3.25",
  "+4",
  " 42 ",
  ".5",
  "1,200.00",
  "0",
  "-0",
  "7",
  "3.14159",
  "15 ",
  "5%",
  "007",
  "01234",
  "-007",
  "12345678901234567890",
  "9007199254740993",
];

/** The sheets calculated as one workbook, each formatted for display unless `skipFormatting`. */
const calculatedWorkbook = (sheets: SheetData[], skipFormatting: boolean): CalculatedSheet[] =>
  sheets.map((sheet) => calculateSheet(sheet, sheets, { skipFormatting }));

const calculated = (text: string, skipFormatting: boolean): unknown[][] => {
  const sheet: SheetData = { name: "S", data: normalizeData([[{ v: text }, { v: "=A1+0" }, { v: "=ISTEXT(A1)" }]]) };
  return calculatedWorkbook([sheet], skipFormatting)[0]?.data ?? [];
};

describe(`a written number in the grid, generated (WRITTEN_NUMBER_SEED=${baseSeed})`, () => {
  it("holds the number formulas read there, shown as written when a format writes it back; a code stays text", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CELLS }, () => pick(random, WRITTEN)).forEach((text) => {
      const [raw = [], shown = []] = [calculated(text, true)[0], calculated(text, false)[0]];
      const read = writtenNumber(text);
      if (read === null) {
        assert.equal(isCodeText(text), true, `${text}: only a code is left as text here`);
        assert.deepEqual([raw[0], raw[2]], [text, true], `${text}: a code is text in the grid and to ISTEXT`);
        return;
      }
      assert.deepEqual([raw[0], raw[1], raw[2]], [read.value, read.value, false], `${text}: the grid holds what A1+0 reads`);
      if (read.format !== null) assert.equal(shown[0], text.trim(), `${text}: shown as written`);
    });
  });
});

describe("text in a Text-format cell (@)", () => {
  const TEXT_CELLS = [
    { v: "15", f: "@" },
    { v: "2025-01-03", f: "@" },
    { v: "1,200", f: "@" },
    { v: 15, f: "@" },
  ];
  const answers = (formulas: string[]): unknown[] => {
    const input: SheetData = { name: "In", data: normalizeData([TEXT_CELLS]) };
    const out: SheetData = { name: "Out", data: normalizeData([formulas.map((v) => ({ v }))]) };
    return calculatedWorkbook([input, out], true)[1]?.data[0] ?? [];
  };

  it("stays text in the grid, a date included", () => {
    const input: SheetData = { name: "In", data: normalizeData([TEXT_CELLS]) };
    assert.deepEqual(calculatedWorkbook([input], true)[0]?.data[0], ["15", "2025-01-03", "1,200", 15]);
  });

  it("is text to formulas on any sheet: SUM skips it, ISTEXT is TRUE, arithmetic still reads its number", () => {
    assert.deepEqual(answers(["=ISTEXT(In!A1)", "=ISTEXT(In!B1)", "=SUM(In!A1:D1)", "=COUNT(In!A1:D1)", "=In!A1+0", "=In!A1"]), [true, true, 15, 1, 15, "15"]);
  });
});
