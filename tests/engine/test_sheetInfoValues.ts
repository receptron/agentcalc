// SHEET and SHEETS of a value that is no reference are #N/A, CELL("contents") of a blank cell is 0 and
// CELL("protect") is 1, as Excel records. The generated check gives SHEET and SHEETS literal values and
// compares each answer with the rule; rerun one with SHEET_INFO_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { sheetNumberOfValue } from "../../src/engine/functions/workbook-info-math.ts";
import { NA_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SHEET_NAMES = ["Main", "Data", "My Data"];

describe("sheetNumberOfValue", () => {
  it("numbers a sheet named by text, without case", () => {
    assert.equal(sheetNumberOfValue("Main", SHEET_NAMES), 1);
    assert.equal(sheetNumberOfValue("data", SHEET_NAMES), 2);
    assert.equal(sheetNumberOfValue("MY DATA", SHEET_NAMES), 3);
  });

  it("is #N/A for text naming no sheet", () => {
    ["", " ", "Nope", "A1", "Data!A1", "1", "My  Data"].forEach((text) => assert.equal(sheetNumberOfValue(text, SHEET_NAMES), NA_ERROR, text));
    assert.equal(sheetNumberOfValue("Main", []), NA_ERROR);
  });

  it("is #N/A for any value that is not text: a number, a logical, an array", () => {
    [0, 1, 2, -1, 1.5, Number.NaN, true, false, null, [["Data"]], [["Main"], ["Data"]], [[1]], []].forEach((value) =>
      assert.equal(sheetNumberOfValue(value, SHEET_NAMES), NA_ERROR, JSON.stringify(value)),
    );
  });
});

describe("SHEET, SHEETS and CELL against Excel's recorded answers", () => {
  recordedCases("sheet-info-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const GENERATED_CASES = 600;
const SPREAD = 2000;
const baseSeed = Number(process.env["SHEET_INFO_SEED"] ?? Date.now() % 1_000_000);

/** A literal argument and what SHEET answers for it by the rule, an error as its code. */
interface Literal {
  text: string;
  sheet: number | string;
}

const NA = NA_ERROR.code;

function textLiteral(name: string): Literal {
  const sheet = sheetNumberOfValue(name, SHEET_NAMES);
  return { text: `"${name}"`, sheet: typeof sheet === "number" ? sheet : sheet.code };
}

const LITERALS: ((random: Random) => Literal)[] = [
  (random) => ({ text: String(Math.round((random() - 0.5) * SPREAD)), sheet: NA }),
  (random) => ({ text: pick(random, ["TRUE", "FALSE", '{"Data";"Main"}', '{"Nope";"Nope"}', "{1,2}", '{"Main","Data"}']), sheet: NA }),
  (random) => textLiteral(pick(random, [...SHEET_NAMES, "data", "MAIN", "my data", "Nope", "", "A1", "Sheet1"])),
  (random) =>
    pick(random, [
      { text: "#REF!", sheet: REF_ERROR.code },
      { text: "#VALUE!", sheet: VALUE_ERROR.code },
      { text: "NA()", sheet: NA },
    ]),
];

/** Each formula's answer, the formulas in column A of the first of three sheets. */
function answers(formulas: readonly string[]): CellValue[] {
  const sheets = SHEET_NAMES.map((name, index) => ({ name, data: index === 0 ? formulas.map((v) => [{ v }]) : [[{ v: 1 }]] }));
  const [main] = new SpreadsheetEngine().calculateWorkbook(sheets);
  return formulas.map((_, row) => main?.data[row]?.[0] ?? "");
}

/** SHEETS answers #N/A for every literal but an error, which it passes on. */
const sheetsAnswer = (sheet: number | string): number | string => (sheet === REF_ERROR.code || sheet === VALUE_ERROR.code ? sheet : NA);

describe("SHEET and SHEETS of generated literal values", () => {
  it(`answer by the rule (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    const literals = Array.from({ length: GENERATED_CASES }, () => pick(random, LITERALS)(random));
    const found = answers(literals.flatMap(({ text }) => [`=SHEET(${text})`, `=SHEETS(${text})`]));
    literals.forEach((literal, index) => {
      assert.equal(found[2 * index], literal.sheet, `seed ${baseSeed}: SHEET(${literal.text})`);
      assert.equal(found[2 * index + 1], sheetsAnswer(literal.sheet), `seed ${baseSeed}: SHEETS(${literal.text})`);
    });
  });
});
