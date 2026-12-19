// A range decided by a value before it (`"q":C5`) fails before any call after it is evaluated, or looked into for a
// blank cell it answers: so the formula reads none of that call's cells, and `TRUE` and `TRUE()` answer alike. The
// generated check writes each formula in B3, inside ranges its calls read; rerun one seed with DECIDED_RANGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const GRID_SIZE = 8;
const [FORMULA_ROW, FORMULA_COLUMN] = [2, 1];
const FILLED_EVERY = 3;
const TRIALS = 200;
const SEED = Number(process.env["DECIDED_RANGE_SEED"] ?? Date.now() % 1_000_000);

/** What `formula` answers in B3 of a sheet holding numbers in some cells, or none. */
function answerInB3(formula: string, filled: boolean): CellValue {
  const data = Array.from({ length: GRID_SIZE }, (_, row) =>
    Array.from({ length: GRID_SIZE }, (_, col) => {
      if (row === FORMULA_ROW && col === FORMULA_COLUMN) return { v: formula };
      return { v: filled && (row + col) % FILLED_EVERY === 0 ? row * GRID_SIZE + col : "" };
    }),
  );
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[FORMULA_ROW]?.[FORMULA_COLUMN];
}

const LEFT = ['CHOOSE(1,"q")', 'CHOOSE(1,"q",#VALUE!)', 'IF(TRUE,"x",A1)', "IF(FALSE,1,A2)", "A1", "1", "#N/A", "CHOOSE(2,A1,A6)"];
const ENDS = ["C5", "C5:B5", "A6", "D7"];
const LOGICAL = ["TRUE", "FALSE", "1"];
const RIGHT = ["IF(A3:F5,A4,0)", "IF(5-A3:F5,INDEX(C6:A4,1,1),0)", "IF(A3:F5,1,0)", "IF(TRUE,A6,0)", "CHOOSE(1,A4)", "IFERROR(A6,1)", "SUM(A3:F5)"];

const generatedFormula = (random: Random): string =>
  `=${pick(random, LEFT)}:${pick(random, ENDS)}${pick(random, ["&", "+", ">", "="])}${pick(random, LOGICAL)}${pick(random, [">", "&", "+"])}${pick(random, RIGHT)}`;

const asCalls = (formula: string): string => formula.replaceAll(/\b(TRUE|FALSE)\b(?!\()/g, "$1()");

describe("a range decided by a value before a call", () => {
  it("answers the range's failure, whether TRUE is written as a word or a call", () => {
    ["TRUE", "TRUE()"].forEach((logical) =>
      assert.equal(answerInB3(`=CHOOSE(1,"q""#",#VALUE!):C5:B5&${logical}>IF(5-A3:F5,INDEX(C6:A4,1,1),0)`, false), "#VALUE!", logical),
    );
    assert.equal(answerInB3('=CHOOSE(1,"q"):C5&FALSE>IF(A3:F5,A4,0)', true), "#VALUE!");
  });

  it("still reads a call after an error that decides no range, its own cell included", () => {
    assert.equal(answerInB3("=#VALUE!>IF(A3:F5,1,0)", false), "#REF!");
  });

  it(`answers each generated formula alike with TRUE and FALSE written as calls (DECIDED_RANGE_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const formula = generatedFormula(random);
      const filled = random() < 0.5;
      assert.deepEqual(answerInB3(asCalls(formula), filled), answerInB3(formula, filled), formula);
    });
  });
});
