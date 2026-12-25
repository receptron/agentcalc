// ANOVA2, VECTOR.AUTOREG, JOHANSEN.TEST, COINT.TEST's x and CLUSTER.SCORE keep a table too large to lay out as its
// stored cells; each answered #ERROR! on S!A1:XFD262144. A table of numbers holding a blank is #VALUE!, so such a table
// answers its first error cell, else #VALUE! for its blank places; CLUSTER.SCORE pairs complete rows with their
// labels as it does any table (part of #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CALC_ERROR, DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { answerOn, HUGE, onEmpty } from "./oversizedSheets.ts";

// A body error past a header error, and a text cell before both in reading order.
const ERRORS: SheetData = {
  name: "S",
  data: [
    [{ v: "=NA()" }, 1],
    ["x", { v: "=1/0" }],
  ],
};
const onErrors = (formula: string): unknown => answerOn([ERRORS], formula.replaceAll("@", HUGE));

// A table as wide as these columns, as tall as the sheet, is too large to lay out, and so is a column beside it.
const SHEET_ROWS = 1048576;
const narrowData = `S!A1:EZ${SHEET_ROWS}`;
const labelColumn = `S!FA1:FA${SHEET_ROWS}`;

describe("ANOVA2, VECTOR.AUTOREG, JOHANSEN.TEST and COINT.TEST on a table too large to lay out (part of #748)", () => {
  it("answers #VALUE! for its blank places, as a laid-out table holding a blank does", () => {
    ["=ANOVA2(@)", "=VECTOR.AUTOREG(@)", '=VECTOR.AUTOREG(@,1,"c",1,"coef",TRUE)', "=JOHANSEN.TEST(@,0,1)", "=COINT.TEST({1;2;3},@)"].forEach((formula) =>
      assert.deepEqual(onEmpty(formula), VALUE_ERROR.code, formula),
    );
  });

  it("answers its first error cell in reading order before the blanks and the text", () => {
    ["=ANOVA2(@)", "=VECTOR.AUTOREG(@)", "=JOHANSEN.TEST(@,0,1)", "=COINT.TEST({1;2;3},@)"].forEach((formula) =>
      assert.deepEqual(onErrors(formula), NA_ERROR.code, formula),
    );
  });

  it("leaves VECTOR.AUTOREG's header row out of the body", () => {
    assert.deepEqual(onErrors('=VECTOR.AUTOREG(@,1,"c",1,"coef",TRUE)'), DIV_ZERO_ERROR.code);
  });

  it("reads the settings in the order a laid-out table does", () => {
    assert.deepEqual(onEmpty("=ANOVA2(@,0)"), answerOn([], "=ANOVA2({1,2;3,4},0)"));
    assert.deepEqual(onEmpty('=VECTOR.AUTOREG(@,1,"c",1,"coef","x")'), VALUE_ERROR.code);
    assert.deepEqual(onErrors("=JOHANSEN.TEST(@,7,1)"), NA_ERROR.code);
  });
});

describe("CLUSTER.SCORE on a table or labelling too large to lay out (part of #748)", () => {
  it("answers the data's first error cell, then the labels', then #N/A for labels of another length", () => {
    assert.deepEqual(onErrors("=CLUSTER.SCORE(@,{1;2})"), NA_ERROR.code);
    assert.deepEqual(onEmpty("=CLUSTER.SCORE(@,{1;2})"), NA_ERROR.code);
    assert.deepEqual(onErrors("=CLUSTER.SCORE({1,2;3,4},@)"), NA_ERROR.code);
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

  it("answers #NUM! for kept rows it could not lay out", () => {
    const full: SheetData = { name: "S", data: [Array.from({ length: 156 }, (_, column) => column)] };
    assert.deepEqual(answerOn([full], `=CLUSTER.SCORE(${narrowData},${labelColumn})`), NUM_ERROR.code);
  });
});
