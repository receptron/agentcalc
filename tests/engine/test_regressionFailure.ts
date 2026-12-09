// How LINEST, LOGEST, TREND and GROWTH read an error in an argument: the pure rule, and a generated
// property over every argument place (an error there is #VALUE!, or #REF! where known_x's shape is
// checked first). Generated cases print their seed; rerun one with REGRESSION_ERROR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { asRegressionFailure } from "../../src/engine/functions/regressionFailure.ts";
import { spreadsheetError, SPREADSHEET_ERRORS, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valuesOf } from "./formulaColumns.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("asRegressionFailure", () => {
  it("reads each of Excel's error values as #VALUE!", () => {
    SPREADSHEET_ERRORS.filter((code) => code !== "#ERROR!").forEach((code) => assert.equal(asRegressionFailure(spreadsheetError(code)), VALUE_ERROR, code));
  });

  it("keeps #ERROR!, the engine's refusal of a formula, and every value that is not an error", () => {
    assert.equal(asRegressionFailure(spreadsheetError("#ERROR!")), spreadsheetError("#ERROR!"));
    [0, -1.5, Number.NaN, true, false, "", "x", null, undefined].forEach((value) => assert.equal(asRegressionFailure(value), value, String(value)));
    const table = [[1, 2]];
    assert.equal(asRegressionFailure(table), table);
  });
});

const KNOWN_Y = [3, 5, 9, 11];
const KNOWN_X = [1, 2, 4, 5];
const NEW_X = [6, 7];
/** Column D holds the error cells; each error source is one value, a cell or a calculation. */
const ERROR_CELLS = ["=NA()", "=1/0", "=SQRT(-1)", '="a"+1'];
const ERROR_SOURCES = ["D1", "D2", "D3", "D4", "NA()", "1/0", "SQRT(-1)"];
const VALID: Record<string, readonly string[]> = {
  LINEST: ["A1:A4", "B1:B4", "TRUE", "FALSE"],
  LOGEST: ["A1:A4", "B1:B4", "TRUE", "TRUE"],
  TREND: ["A1:A4", "B1:B4", "C1:C2", "TRUE"],
  GROWTH: ["A1:A4", "B1:B4", "C1", "FALSE"],
};
const KNOWN_X_PLACE = 1;
const CASES = 200;
const baseSeed = Number(process.env["REGRESSION_ERROR_SEED"] ?? Date.now() % 1_000_000);

/** The error the call answers with `source` in argument `place`: known_x's one value beside four y is
 *  a shape that fits no layout, #REF!, checked before any cell; anywhere else, #VALUE!. */
const expectedAt = (place: number): string => (place === KNOWN_X_PLACE ? "#REF!" : "#VALUE!");

describe("an error in any argument place of LINEST, LOGEST, TREND and GROWTH", () => {
  it(`answers #VALUE! (#REF! for known_x's shape), never the error itself (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const name = pick(random, Object.keys(VALID));
      const args = [...(VALID[name] ?? [])];
      const place = Math.floor(random() * args.length);
      args[place] = pick(random, ERROR_SOURCES);
      const formula = `=${name}(${args.join(",")})`;
      const [answer] = valuesOf([formula], [KNOWN_Y, KNOWN_X, NEW_X, ERROR_CELLS]);
      assert.equal(answer, expectedAt(place), `${formula} (seed ${baseSeed})`);
    });
  });
});
