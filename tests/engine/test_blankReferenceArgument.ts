// A reference to one blank cell given as a whole argument: MODE, the covariances and ARRAYTOTEXT
// read it as #VALUE!, VALUETOTEXT as nothing to write, and LINEST's family answers #REF! for known_x
// of a shape that fits no reading of known_y before reading its cells. The generated checks put the
// blank in every argument position; rerun one seed with BLANK_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankReferenceAnswer, firstBlankReference, namesOneBlankCell } from "../../src/engine/blankReferenceArgument.ts";
import { errorCodeOf } from "../../src/engine/index.ts";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { answerOf, BLANK, generatedCalls, VALUE_ERROR_CELL } from "./blankReferenceCalls.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom } from "./seededRandom.ts";

const isBlank = (arg: string): boolean => arg === "B2" || arg === "(B2)" || arg.startsWith("B2:");
const noError = (): undefined => undefined;

describe("firstBlankReference and blankReferenceAnswer", () => {
  it("finds the first argument naming one blank cell, trimmed, and no range", () => {
    assert.equal(firstBlankReference(["1", " B2 ", "B2"], isBlank), 1);
    assert.equal(firstBlankReference(["(B2)"], isBlank), 0);
    assert.equal(firstBlankReference(["B2:B3", "1"], isBlank), -1);
    assert.equal(firstBlankReference(["", "  "], isBlank), -1);
    assert.equal(firstBlankReference([], isBlank), -1);
    assert.equal(firstBlankReference(["B2"], undefined), -1);
  });

  it("answers #VALUE!, or an error among the arguments before the blank one", () => {
    assert.equal(blankReferenceAnswer(["B2", "1"], isBlank, noError), VALUE_ERROR);
    assert.equal(
      blankReferenceAnswer(["A1", "B2"], isBlank, (before) => (before.includes("A1") ? NA_ERROR : undefined)),
      NA_ERROR,
    );
    assert.equal(
      blankReferenceAnswer(["1", "2"], isBlank, () => DIV_ZERO_ERROR),
      undefined,
    );
    assert.equal(blankReferenceAnswer([], isBlank, noError), undefined);
  });

  it("asks the arguments before the blank one only", () => {
    const asked: string[][] = [];
    blankReferenceAnswer(["1", "2", "B2", "3"], isBlank, (before) => {
      asked.push(before);
      return undefined;
    });
    assert.deepEqual(asked, [["1", "2"]]);
  });

  it("does not read a range or text as one blank cell", () => {
    assert.equal(namesOneBlankCell("B2:B3", isBlank), false);
    assert.equal(namesOneBlankCell('"B2"', isBlank), false);
    assert.equal(namesOneBlankCell(" B2", isBlank), true);
  });
});

const SEED = Number(process.env["BLANK_REFERENCE_SEED"] ?? Date.now() % 2 ** 31);
const ROUNDS = 25;

const nameOf = (formula: string): string => formula.slice(1, formula.indexOf("("));
const LONE_BLANK = /(?<=[(,])\(?B2\)?(?=[,)])/;
const inBlanksPlace = (formula: string, cell: string): string => formula.replaceAll(new RegExp(LONE_BLANK.source, "g"), cell);
const topOf = (formula: string): unknown => {
  const value = answerOf(formula)[0]?.[0];
  return errorCodeOf(value) ?? value;
};

describe(`generated calls with a blank argument (seed ${SEED})`, () => {
  // A few calls written out, so each property meets at least one whatever the seed draws.
  const written = ["=MODE(B2,2,3)", "=MODE.MULT(B4,(B2))", "=COVAR(C1:C3,B2)", "=ARRAYTOTEXT(B2,1)", "=VALUETOTEXT(B2,B4)"];
  const calls = [...written, ...Array.from({ length: ROUNDS }, (_, round) => generatedCalls(seededRandom(SEED + round))).flat()];

  it("MODE and the covariances answer as with a #VALUE! cell in the blank's place", () => {
    calls
      .filter((formula) => /^(MODE|COVAR)/.test(nameOf(formula)) && LONE_BLANK.test(formula))
      .forEach((formula) => assert.deepEqual(answerOf(formula), answerOf(inBlanksPlace(formula, VALUE_ERROR_CELL)), formula));
  });

  it("ARRAYTOTEXT answers #VALUE! and VALUETOTEXT writes nothing, after the format's error", () => {
    const blankAnswers: Record<string, string> = { ARRAYTOTEXT: "#VALUE!", VALUETOTEXT: "" };
    calls
      .filter((formula) => /^=(ARRAY|VALUE)TOTEXT\(B2[,)]/.test(formula))
      .forEach((formula) => {
        const withNumber = topOf(formula.replace(`(${BLANK}`, "(1"));
        const formatError = typeof withNumber === "string" && withNumber.startsWith("#") ? withNumber : undefined;
        assert.equal(topOf(formula), formatError ?? blankAnswers[nameOf(formula)], formula);
      });
  });
});

const SHAPES: Record<string, [number, number]> = {
  "{1;2;3}": [3, 1],
  "C1:C3": [3, 1],
  "E1:E5": [5, 1],
  "{1,2,3}": [1, 3],
  B2: [1, 1],
  B1: [1, 1],
  B3: [1, 1],
  B4: [1, 1],
  "0": [1, 1],
  '""': [1, 1],
  "D1:D3": [3, 1],
  "{1;2}": [2, 1],
  "C1:D3": [3, 2],
};

/** Whether known_x of shape `x` fits a reading of known_y of shape `y`: the same shape, a variable per
 *  column beside a column of y, or a variable per row beside a row of y. */
const fits = ([yRows, yCols]: [number, number], [xRows, xCols]: [number, number]): boolean =>
  (xRows === yRows && xCols === yCols) || (yCols === 1 && xRows === yRows) || (yRows === 1 && xCols === yCols);

describe(`LINEST's family checks known_x's shape first (seed ${SEED})`, () => {
  it("is #REF! for known_x that fits no reading of known_y, whatever its cells hold", () => {
    const calls = Array.from({ length: ROUNDS }, (_, round) => generatedCalls(seededRandom(SEED + round))[3] ?? "");
    calls.forEach((formula) => {
      const [y = "", x = ""] = formula.slice(formula.indexOf("(") + 1, -1).split(/,(?![^{]*})/);
      const [yShape, xShape] = [SHAPES[y], SHAPES[x]];
      assert.ok(yShape && xShape, formula);
      if (!fits(yShape, xShape)) assert.equal(topOf(formula), "#REF!", formula);
    });
  });
});

describe("LINEST's family reads known_y before known_x's shape", () => {
  it("answers #VALUE! for a blank known_y beside known_x of another size, at one new x too", () => {
    ["=TREND(B2,{1;2;3;4;5},4)", "=TREND(B2,{1;2;3;4;5})", "=LINEST(B2,{1;2;3;4;5})"].forEach((formula) => assert.equal(topOf(formula), "#VALUE!", formula));
  });
});

describe("a blank cell given as an argument, against Excel's recorded answers", () => {
  recordedCases("blank-reference-argument-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
