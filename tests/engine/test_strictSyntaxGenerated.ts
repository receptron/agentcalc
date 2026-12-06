// Generated checks for refusing what Excel refuses (#660, #655): the rules leave every formula of the general
// generator as written, a refused operator or separator is #ERROR!, a reference past the grid is an error IFERROR
// catches, and the export keeps its own answer for each. Rerun with STRICT_SYNTAX_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { operatorsAndSeparatorsInPlace } from "../../src/engine/formulaSyntax.ts";
import { withOffGridReferencesAsNames } from "../../src/engine/offGridReferences.ts";
import { withRangeChainsOnOneSheet } from "../../src/engine/rangeChainSheets.ts";
import { calculateWorkbook } from "../../src/engine/index.ts";
import { excelStoredFormula } from "../../src/vue/xlsxFormula.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { expression } from "./formulaGenerator.ts";
import { seededRandom } from "./seededRandom.ts";
import { strictCase } from "./strictSyntaxGenerator.ts";

const SEED = Number(process.env.STRICT_SYNTAX_SEED ?? Date.now() % 100000);
const FORMULA_COUNT = 400;
const CALCULATED_COUNT = 60;
const SHEETS = ["Sheet1", "Sheet2", "My Sheet"];
const isSheetName = (name: string): boolean => SHEETS.some((sheet) => sheet.toLowerCase() === name.toLowerCase());
const noFunction = (): boolean => false;
const seedNote = (formula: string): string => `${formula} (STRICT_SYNTAX_SEED=${SEED})`;

/** What each formula answers in Sheet1, below a row of numbers, beside Sheet2 and My Sheet. */
function answers(formulas: readonly string[]): CellValue[] {
  const numbers = [1, 2, 3, 4, 5, 6];
  const [sheet] = calculateWorkbook([
    { name: "Sheet1", data: [numbers, ...formulas.map((v) => [{ v }])] },
    { name: "Sheet2", data: [numbers] },
    { name: "My Sheet", data: [numbers] },
  ]);
  return formulas.map((_, index) => sheet?.data[index + 1]?.[0] ?? null);
}

describe(`generated formulas at the edges of Excel's grammar and grid (seed ${SEED})`, () => {
  const random = seededRandom(SEED);

  it("leave every formula of the general generator as written, the sheet chains it may write aside", () => {
    Array.from({ length: FORMULA_COUNT }, () => expression(random)).forEach((body) => {
      assert.equal(operatorsAndSeparatorsInPlace(body), true, seedNote(body));
      const chained = withRangeChainsOnOneSheet(body, isSheetName);
      const onGrid = withOffGridReferencesAsNames(chained, noFunction);
      assert.ok(onGrid === chained || /\b0:|:0\b/.test(chained), seedNote(body));
    });
  });

  it("refuse an operator or separator out of place, valid spellings left alone", () => {
    Array.from({ length: FORMULA_COUNT }, () => strictCase(random)).forEach(({ kind, formula }) => {
      assert.equal(operatorsAndSeparatorsInPlace(formula), kind !== "refused", seedNote(formula));
      if (kind === "valid")
        assert.equal(
          withOffGridReferencesAsNames(formula, (name) => name === "SQRT"),
          formula,
          seedNote(formula),
        );
      if (kind === "offGrid") assert.notEqual(withOffGridReferencesAsNames(formula, noFunction), formula, seedNote(formula));
    });
  });

  it("calculate a refused formula as #ERROR!, and one past the grid as an error IFERROR catches", { timeout: 60_000 }, () => {
    const cases = Array.from({ length: CALCULATED_COUNT }, () => strictCase(random, random() < 0.5 ? "refused" : "offGrid"));
    const wrapped = cases.map(({ kind, formula }) => (kind === "refused" ? `=${formula}` : `=IFERROR(${formula},"caught")`));
    answers(wrapped).forEach((value, index) => assert.equal(value, cases[index]?.kind === "refused" ? "#ERROR!" : "caught", seedNote(wrapped[index] ?? "")));
  });

  it("keep the export's answer: a refused formula is no stored formula", () => {
    Array.from({ length: FORMULA_COUNT }, () => strictCase(random, "refused")).forEach(({ formula }) =>
      assert.equal(excelStoredFormula(`=${formula}`), null, seedNote(formula)),
    );
  });
});
