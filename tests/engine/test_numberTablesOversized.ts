// ANOVA2, VECTOR.AUTOREG, JOHANSEN.TEST, COINT.TEST's x and CLUSTER.SCORE keep a table too large to lay out as its
// stored cells; each answered #ERROR! on S!A1:XFD262144. A table of numbers holding a blank is #VALUE!, so such a table
// answers its first error cell, else #VALUE! for its blank places; CLUSTER.SCORE pairs complete rows with their
// labels as it does any table, whatever the table's size (part of #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CALC_ERROR, DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { answerOn, HUGE, onEmpty } from "./oversizedSheets.ts";

// Text first, then an error that reading order meets before the one a column-by-column read meets first.
const ERRORS: SheetData = {
  name: "S",
  data: [
    ["x", { v: "=1/0" }],
    [{ v: "=NA()" }, 1],
  ],
};
const onErrors = (formula: string): unknown => answerOn([ERRORS], formula.replaceAll("@", HUGE));

type Cell = SheetData["data"][number][number];

// A table as wide as these columns, as tall as the sheet, is too large to lay out; the labels beside it are as tall.
const SHEET_ROWS = 1048576;
const DATA_COLUMNS = 156;
const CLUSTERED_ROWS = 3;
const narrowData = `S!A1:EZ${SHEET_ROWS}`;
const labelColumn = `S!FA1:FA${SHEET_ROWS}`;

/** A blank data row labelled 1, so the kept rows keep their places, then rows of 1s, 2s and 3s across the data's
 *  columns, labelled 0, 1 and 1 beside them, the first of those labels replaced. */
const clusteredSheet = (firstLabel: Cell = 0): SheetData => ({
  name: "S",
  data: [
    [...Array.from({ length: DATA_COLUMNS }, () => null), 1],
    ...Array.from({ length: CLUSTERED_ROWS }, (_, row) => [...Array.from({ length: DATA_COLUMNS }, () => row + 1), row === 0 ? firstLabel : 1]),
  ],
});
const LAID_OUT_ROWS = CLUSTERED_ROWS + 1;

describe("ANOVA2, VECTOR.AUTOREG, JOHANSEN.TEST and COINT.TEST on a table too large to lay out (part of #748)", () => {
  it("answers #VALUE! for its blank places, as a laid-out table holding a blank does", () => {
    ["=ANOVA2(@)", "=VECTOR.AUTOREG(@)", '=VECTOR.AUTOREG(@,1,"c",1,"coef",TRUE)', "=JOHANSEN.TEST(@,0,1)", "=COINT.TEST({1;2;3},@)"].forEach((formula) =>
      assert.deepEqual(onEmpty(formula), VALUE_ERROR.code, formula),
    );
  });

  it("answers its first error cell in reading order before the blanks and the text", () => {
    ["=ANOVA2(@)", "=VECTOR.AUTOREG(@)", "=JOHANSEN.TEST(@,0,1)", "=COINT.TEST({1;2;3},@)"].forEach((formula) =>
      assert.deepEqual(onErrors(formula), DIV_ZERO_ERROR.code, formula),
    );
  });

  it("leaves VECTOR.AUTOREG's header row out of the body, and reads the flag before the body", () => {
    assert.deepEqual(onErrors('=VECTOR.AUTOREG(@,1,"c",1,"coefficients",TRUE)'), NA_ERROR.code);
    assert.deepEqual(onErrors('=VECTOR.AUTOREG(@,1,"c",1,"coefficients","x")'), VALUE_ERROR.code);
  });

  it("reads the settings in the order a laid-out table does", () => {
    assert.deepEqual(onEmpty("=ANOVA2(@,0)"), answerOn([], "=ANOVA2({1,2;3,4},0)"));
    assert.deepEqual(onEmpty('=VECTOR.AUTOREG(@,1,"c",1,"coef","x")'), VALUE_ERROR.code);
    assert.deepEqual(onErrors("=JOHANSEN.TEST(@,7,1)"), DIV_ZERO_ERROR.code);
  });
});

describe("CLUSTER.SCORE on a table or labelling too large to lay out (part of #748)", () => {
  it("answers the data's first error cell, then the labels', then #N/A for labels of another length", () => {
    assert.deepEqual(onErrors("=CLUSTER.SCORE(@,S!A2)"), DIV_ZERO_ERROR.code);
    assert.deepEqual(onEmpty("=CLUSTER.SCORE(@,{1;2})"), NA_ERROR.code);
    assert.deepEqual(onErrors("=CLUSTER.SCORE({1,2;3,4},@)"), DIV_ZERO_ERROR.code);
    assert.deepEqual(onEmpty("=CLUSTER.SCORE({1,2;3,4},@)"), NA_ERROR.code);
    const labelError: SheetData = { name: "S", data: [[1, 2, { v: "=1/0" }]] };
    assert.deepEqual(answerOn([labelError], `=CLUSTER.SCORE({1,2;3,4},${HUGE})`), DIV_ZERO_ERROR.code);
  });

  it("pairs no row of a table too large to lay out, as no row of it is complete", () => {
    const sheet: SheetData = {
      name: "S",
      data: [
        [1, 2],
        [3, 4],
      ],
    };
    assert.deepEqual(answerOn([sheet], `=CLUSTER.SCORE(${narrowData},${labelColumn})`), CALC_ERROR.code);
  });

  // A score is computed over the paired rows only, so a table too large to lay out scores them as laid out.
  it("scores the complete rows of a table too large to lay out as the same rows laid out", () => {
    const [stored, laidOut] = [narrowData, `S!A1:EZ${LAID_OUT_ROWS}`].map((data, at) =>
      answerOn([clusteredSheet()], `=CLUSTER.SCORE(${data},${at === 0 ? labelColumn : `S!FA1:FA${LAID_OUT_ROWS}`})`),
    );
    assert.deepEqual(stored, laidOut);
    assert.equal(typeof stored, "number");
    assert.deepEqual(answerOn([clusteredSheet()], `=CLUSTER.SCORE(${narrowData},S!FA1:FA${CLUSTERED_ROWS})`), NA_ERROR.code);
    assert.deepEqual(answerOn([clusteredSheet()], `=CLUSTER.SCORE(${narrowData},S!FB1:FB${SHEET_ROWS})`), CALC_ERROR.code);
    assert.deepEqual(answerOn([clusteredSheet({ v: "=1/0" })], `=CLUSTER.SCORE(${narrowData},${labelColumn})`), DIV_ZERO_ERROR.code);
  });
});
