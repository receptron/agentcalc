// A COUNTIF-family criteria that is, or names, a logical or an error value matches the cells holding
// that value (src/engine/criteriaValue.ts), as Excel's recorded answers show
// (tests/engine/fixtures/criteria-logical-error-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueCriteria, valueCriteriaMatcher } from "../../src/engine/criteriaValue.ts";
import { SpreadsheetEngine, errorCodeOf, type CellValue } from "../../src/engine/index.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { storedCell } from "./criteriaGenerator.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const NA = spreadsheetError("#N/A");
const DIV_ZERO = spreadsheetError("#DIV/0!");
const CELLS: CellValue[] = [true, false, "TRUE", "true", 1, 0, "", NA, DIV_ZERO, "#N/A", "x"];

/** Which of CELLS a criteria matches, by position; undefined when it is no value criteria. */
const matchedPlaces = (criteria: CellValue): number[] | undefined => {
  const read = valueCriteria(criteria);
  return read ? CELLS.flatMap((cell, place) => (valueCriteriaMatcher(read)(cell) ? [place] : [])) : undefined;
};

describe("valueCriteria", () => {
  it("reads an error value, a logical, and text naming one in any case after = or ==", () => {
    assert.deepEqual(valueCriteria(NA), { target: "#N/A", negated: false });
    assert.deepEqual(valueCriteria(false), { target: false, negated: false });
    assert.deepEqual(valueCriteria("TRUE"), { target: true, negated: false });
    assert.deepEqual(valueCriteria("=false"), { target: false, negated: false });
    assert.deepEqual(valueCriteria("==True"), { target: true, negated: false });
    assert.deepEqual(valueCriteria("#div/0!"), { target: "#DIV/0!", negated: false });
    assert.deepEqual(valueCriteria("=#NAME?"), { target: "#NAME?", negated: false });
  });

  it("reads <> and != as the opposite", () => {
    assert.deepEqual(valueCriteria("<>TRUE"), { target: true, negated: true });
    assert.deepEqual(valueCriteria("!=#N/A"), { target: "#N/A", negated: true });
  });

  it("leaves numbers, other text, orderings, spaces and engine-only error names to the text criteria", () => {
    [1, 0, "", "=", "<>", "x", "1", ">TRUE", "<=#N/A", "=<TRUE", " TRUE", "TRUE ", "= TRUE", "TRU*", "#SPILL!", "#ERROR!", "#N/A#N/A"].forEach((criteria) =>
      assert.equal(valueCriteria(criteria), null, String(criteria)),
    );
  });
});

describe("valueCriteriaMatcher", () => {
  it("matches the logical cells only, not text spelling them or numbers", () => {
    assert.deepEqual(matchedPlaces(true), [0]);
    assert.deepEqual(matchedPlaces("true"), [0]);
    assert.deepEqual(matchedPlaces("=FALSE"), [1]);
  });

  it("matches the errors of the same code only, not text spelling them", () => {
    assert.deepEqual(matchedPlaces(NA), [7]);
    assert.deepEqual(matchedPlaces("#N/A"), [7]);
    assert.deepEqual(matchedPlaces(DIV_ZERO), [8]);
    assert.deepEqual(matchedPlaces(spreadsheetError("#REF!")), []);
  });

  it("negated, matches every other cell, a blank included", () => {
    assert.deepEqual(matchedPlaces("<>TRUE"), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(matchedPlaces("<>#N/A"), [0, 1, 2, 3, 4, 5, 6, 8, 9, 10]);
  });
});

/** The answer of `formula` in D1 beside the column A `cells`, its error code for an error. */
function answerBeside(cells: readonly (string | number | boolean)[], formula: string): CellValue | string {
  const rows = Math.max(cells.length, 1);
  const data = Array.from({ length: rows }, (_, row) => [{ v: cells[row] ?? "" }, { v: "" }, { v: "" }, { v: row === 0 ? formula : "" }]);
  const answer = new SpreadsheetEngine().calculate({ name: "S", data }).data[0]?.[3] ?? "";
  return errorCodeOf(answer) ?? answer;
}

const MIXED = [true, 1, 0, false, "TRUE", true, "=NA()", "=1/0", "#N/A"];
const SHEET_ROWS = 1048576;

describe("the COUNTIF family over logical and error cells", () => {
  it("counts by a logical, an error, and text naming one", () => {
    assert.equal(answerBeside(MIXED, '=COUNTIF(A1:A9,"TRUE")'), 2);
    assert.equal(answerBeside(MIXED, '=COUNTIF(A1:A9,"<>"&TRUE)'), 7);
    assert.equal(answerBeside(MIXED, "=COUNTIF(A1:A9,NA())"), 1);
    assert.equal(answerBeside(MIXED, '=COUNTIF(A1:A9,"<>"&NA())'), 1);
    assert.equal(answerBeside(MIXED, '=COUNTIF(A1:A9,"#DIV/0!")'), 1);
    assert.equal(answerBeside(MIXED, '=COUNTIFS(A1:A9,"<>#N/A",A1:A9,"<>TRUE")'), 6);
    assert.equal(answerBeside(MIXED, '=SUMIF(A1:A9,"=FALSE",A1:A9)'), 0);
    assert.equal(answerBeside(MIXED, '=TEXTJOIN(",",,COUNTIF(A1:A9,{1,#N/A,#NULL!}))'), "1,1,0");
  });

  it("answers an error the matched cells hold in the summed range, as before", () => {
    assert.equal(answerBeside(MIXED, "=SUMIF(A1:A9,NA(),A1:A9)"), "#N/A");
    assert.equal(answerBeside(MIXED, "=AVERAGEIF(A1:A9,#REF!)"), "#DIV/0!");
  });

  it("counts the blank places of a range reaching past the sheet as an inequality matches them", () => {
    assert.equal(answerBeside(MIXED, `=COUNTIF(A1:A${SHEET_ROWS},"<>TRUE")`), SHEET_ROWS - 2);
    assert.equal(answerBeside(MIXED, `=COUNTIF(A1:A${SHEET_ROWS},"=#N/A")`), 1);
    assert.equal(answerBeside(MIXED, `=COUNTIFS(A1:A${SHEET_ROWS},"<>#N/A")`), SHEET_ROWS - 1);
  });

  it("matches no text in a range of stored text and numbers, which the criteria index serves", () => {
    const stored = ["TRUE", "true", "#N/A", 1, "x"];
    assert.equal(answerBeside(stored, '=COUNTIF(A1:A5,"TRUE")'), 0);
    assert.equal(answerBeside(stored, '=COUNTIF(A1:A5,"#N/A")'), 0);
    assert.equal(answerBeside(stored, '=COUNTIF(A1:A5,"<>TRUE")'), 5);
    assert.equal(answerBeside(stored, '=COUNTIF(A1:A5,"x")'), 1);
  });
});

// Rerun the generated cases with CRITERIA_VALUE_SEED=<seed>.
const SEED = Number(process.env["CRITERIA_VALUE_SEED"] ?? 680);
const RUNS = 60;
const MAX_CELLS = 12;
const CRITERIA_PER_RUN = 6;
const ERROR_CELLS: Readonly<Record<string, string>> = { "#N/A": "=NA()", "#DIV/0!": "=1/0", "#NUM!": "=SQRT(-1)", "#REF!": "=#REF!" };
const OPERATORS = ["", "=", "==", "<>", "!="];

/** A cell of a range: a stored text or number, a logical, an error formula, or a blank. */
const generatedCell = (random: Random): string | number | boolean =>
  pick(random, [() => storedCell(random), () => pick(random, [true, false]), () => pick(random, Object.values(ERROR_CELLS)), () => ""])();

/** A criteria naming a logical or an error, with the target and negation an independent count needs. */
function generatedCriteria(random: Random): { formula: string; target: boolean | string; negated: boolean } {
  const operator = pick(random, OPERATORS);
  const name = pick(random, ["TRUE", "false", ...Object.keys(ERROR_CELLS)]);
  const target = name.startsWith("#") ? name : name.toUpperCase() === "TRUE";
  return { formula: `"${operator}${name}"`, target, negated: operator === "<>" || operator === "!=" };
}

/** The cell a generated one calculates to, as an independent count reads it. */
const heldValue = (cell: string | number | boolean): string | number | boolean =>
  typeof cell === "string" ? (Object.entries(ERROR_CELLS).find(([, formula]) => formula === cell)?.[0] ?? cell) : cell;

describe(`value criteria over generated ranges against an independent count (seed ${SEED})`, () => {
  it("counts the cells holding the value, or every other cell, in a range read whole or past the sheet", () => {
    const random = seededRandom(SEED);
    Array.from({ length: RUNS }).forEach(() => {
      const cells = Array.from({ length: 1 + Math.floor(random() * MAX_CELLS) }, () => generatedCell(random));
      Array.from({ length: CRITERIA_PER_RUN }, () => generatedCriteria(random)).forEach(({ formula, target, negated }) => {
        const holding = cells.filter((cell) => {
          const held = heldValue(cell);
          return typeof target === "boolean" ? held === target : typeof cell === "string" && cell.startsWith("=") && held === target;
        }).length;
        const label = `${JSON.stringify(cells)} ${formula}`;
        assert.equal(answerBeside(cells, `=COUNTIF(A1:A${cells.length},${formula})`), negated ? cells.length - holding : holding, label);
        assert.equal(answerBeside(cells, `=COUNTIFS(A1:A${SHEET_ROWS},${formula})`), negated ? SHEET_ROWS - holding : holding, label);
      });
    });
  });
});
