// META.ANALYSIS's argument rules: which error answers first (effects and variances before the method, a
// missing sheet before anything), labels as cells (blank, 0, text that spells an error), and the cap on
// distinct variances.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer, EFFECTS, LABELS, spill, VARIANCES } from "./metaAnalysisSheet.ts";
import { MAX_DISTINCT_VARIANCES, metaAnalysis, type Study } from "../../src/engine/functions/meta-analysis-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

describe("META.ANALYSIS's argument order", () => {
  it("answers an error in effects or variances before an unknown method, and a method's before a label's", () => {
    assert.equal(answer('=META.ANALYSIS(A1:A5,B1:B5,"bad")', [["=NA()", ...EFFECTS.slice(1)], VARIANCES, LABELS]), NA_ERROR.code);
    assert.equal(answer('=META.ANALYSIS(A1:A5,B1:B5,"bad")', [EFFECTS, [...VARIANCES.slice(0, 4), "=1/0"], LABELS]), DIV_ZERO_ERROR.code);
    // A scalar that fails answers in its place, after an error cell in an earlier table.
    assert.equal(answer("=META.ANALYSIS(A1:A1,1/0)", [["=NA()"], [1], ["x"]]), NA_ERROR.code);
    assert.equal(answer("=META.ANALYSIS(A1:A1,1/0)", [[1], [1], ["x"]]), DIV_ZERO_ERROR.code);
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,1/0)", [
        [1, "=NA()"],
        [1, 1],
        ["x", "y"],
      ]),
      NA_ERROR.code,
    );
    assert.equal(
      answer("=META.ANALYSIS(NA(),B1:B2)", [
        [1, 2],
        [1, 1],
        ["x", "y"],
      ]),
      NA_ERROR.code,
    );
    assert.equal(answer("=META.ANALYSIS(A1:A1,UNIQUE(1/0))", [["=NA()"], [1], ["x"]]), NA_ERROR.code);
    assert.equal(answer("=META.ANALYSIS(A1:A1,UNIQUE(1/0))", [[1], [1], ["x"]]), DIV_ZERO_ERROR.code);
    assert.equal(answer('=META.ANALYSIS(A1:A5,B1:B5,"bad",C1:C5)', [EFFECTS, VARIANCES, ["=NA()", ...LABELS.slice(1)]]), VALUE_ERROR.code);
  });
});

describe("META.ANALYSIS's missing sheets, blank labels and size", () => {
  it("fails the whole formula on a sheet that does not exist, ahead of any error cell", () => {
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,Missing!B1:B2)", [
        ["=NA()", 1],
        [1, 1],
        ["x", "y"],
      ]),
      REF_ERROR.code,
    );
    assert.equal(
      answer("=META.ANALYSIS(NA(),Missing!B1:B2)", [
        [1, 2],
        [1, 1],
        ["x", "y"],
      ]),
      REF_ERROR.code,
    );
    assert.equal(
      answer('=META.ANALYSIS(A1:A2,B1:B2,"dl",Missing!C1:C2)', [
        ["=NA()", 1],
        [1, 1],
        ["x", "y"],
      ]),
      REF_ERROR.code,
    );
  });

  it("keeps a label that spells an error as text, and answers a label that is one", () => {
    const columns = [
      [1, 2],
      [1, 1],
      ['="#N/A"', "B"],
    ];
    assert.equal(spill('=META.ANALYSIS(A1:A2,B1:B2,,{"#N/A";"B"})', columns)[1]?.[0], "#N/A");
    assert.equal(spill("=META.ANALYSIS(A1:A2,B1:B2,,C1:C2)", columns)[1]?.[0], "#N/A");
    assert.equal(
      answer("=META.ANALYSIS(A1:A2,B1:B2,,C1:C2)", [
        [1, 2],
        [1, 1],
        ["=NA()", "B"],
      ]),
      NA_ERROR.code,
    );
  });

  it("spills a blank label blank and a label of 0 as 0", () => {
    const table = spill("=META.ANALYSIS(A1:A5,B1:B5,,C1:C5)", [EFFECTS, VARIANCES, ["", 0, "Cy", "Di", "Ed"]]);
    assert.deepEqual(
      table.slice(1, 3).map((row) => row[0]),
      ["", 0],
    );
  });

  it("answers #NUM! past the most distinct variances, and pools at the most", () => {
    const studiesWith = (count: number): Study[] => Array.from({ length: count }, (_, index) => ({ label: index + 1, effect: index % 2, variance: 1 + index }));
    assert.equal(metaAnalysis(studiesWith(MAX_DISTINCT_VARIANCES + 1), "dl"), NUM_ERROR);
    assert.ok(Array.isArray(metaAnalysis(studiesWith(MAX_DISTINCT_VARIANCES), "dl")));
    const equal = Array.from({ length: MAX_DISTINCT_VARIANCES + 1 }, (_, index) => ({ label: index + 1, effect: index % 2, variance: 1 }));
    assert.ok(Array.isArray(metaAnalysis(equal, "dl")));
  });
});
